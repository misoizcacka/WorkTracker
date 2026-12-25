package app.koordinate.backgroundlocation

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.google.android.gms.location.LocationServices

/**
 * Starts and stops session tracking. Used by BackgroundLocationModule (check-in from the app)
 * and AutoCheckInManager (check-in from a geofence while the app is closed), so both run
 * exactly the same code.
 */
object TrackingStarter {
    private const val TAG = "TrackingStarter"

    /**
     * Held while tracking stops. AutoCheckOutManager holds it from "is this session still tracked"
     * until it has stopped tracking, so a stop() from the app can't fall in between.
     */
    val stopLock = Any()

    /** The one PendingIntent all geofences use (session tracking and auto check-in). */
    fun geofencePendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            setPackage(context.packageName)
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getBroadcast(context, Constants.GEOFENCE_PENDING_INTENT_REQUEST_CODE, intent, flags)
    }

    /** True while a work session is being tracked (start() was called and stop() wasn't). */
    fun isTrackingSession(context: Context): Boolean {
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(Constants.KEY_WORKER_ID, null) != null &&
            prefs.getString(Constants.KEY_ASSIGNMENT_ID, null) != null
    }

    fun currentSessionId(context: Context): String? =
        context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            .getString(Constants.KEY_SESSION_ID, null)

    /** True while the tracked session is on a break: the session stays open, nothing is recorded. */
    fun isPaused(context: Context): Boolean =
        context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(Constants.KEY_TRACKING_PAUSED, false)

    /**
     * Break: stops location recording but keeps the session (so auto check-in stays off and
     * resume() continues the same session). The paused flag makes every restart path (service
     * restart, boot, alarms, geofence broadcasts) stay quiet until resume() or stop().
     * Returns false if no session is tracked.
     */
    fun pause(context: Context): Boolean {
        synchronized(stopLock) {
            if (!isTrackingSession(context)) return false
            val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit()
                .putBoolean(Constants.KEY_TRACKING_PAUSED, true)
                .remove(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING)
                .commit()
            context.stopService(Intent(context, PeriodicLocationTrackingService::class.java))
            BackgroundLocationManager.stopPeriodicUpdates(context)
            // The worker may leave the site on a break: after the break automatic check-out
            // needs a fresh arrival at the last site before it can trigger.
            AutoCheckOutManager.onTrackingStopped(context)
        }
        // Session geofences; auto check-in geofences are not registered during a session.
        LocationServices.getGeofencingClient(context).removeGeofences(geofencePendingIntent(context))
        LocationFileLogger.i(context, TAG, "Break started: location recording paused.")
        return true
    }

    /** Ends a break: clears the paused flag and starts the tracking service for the same session. */
    fun resume(context: Context): Boolean {
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        synchronized(stopLock) {
            if (!isTrackingSession(context)) return false
            prefs.edit().remove(Constants.KEY_TRACKING_PAUSED).commit()
        }
        currentSessionId(context)?.takeIf { it.isNotEmpty() }?.let { AutoCheckOutManager.onTrackingStart(context, it) }
        SessionStateWorker.enqueue(context)
        val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
            prefs.getString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, null)?.let { putExtra("geofence_data", it) }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(serviceIntent)
        } else {
            context.startService(serviceIntent)
        }
        LocationFileLogger.i(context, TAG, "Break ended: location recording resumed.")
        return true
    }

    /**
     * Saves the session details and starts the tracking service. Device credentials must already
     * be stored with DeviceAuthenticator. Throws if Android refuses to start the foreground service.
     */
    fun start(
        context: Context,
        workerId: String,
        assignmentId: String,
        companyId: String,
        supabaseUrl: String,
        supabaseKey: String,
        geofenceAssignments: String,
        sessionId: String,
        locationName: String?
    ) {
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        // A different work session means a new check-in. Don't inherit the previous
        // session's inside/outside state or EXIT_PENDING flag, even if stop() was never
        // called for it (e.g. the shift was ended while the app was closed). The session ID
        // also catches a new check-in to the same assignment; without it, fall back to
        // comparing worker and assignment.
        val isSameSession = if (sessionId.isNotEmpty()) {
            prefs.getString(Constants.KEY_SESSION_ID, null) == sessionId
        } else {
            prefs.getString(Constants.KEY_WORKER_ID, null) == workerId &&
                prefs.getString(Constants.KEY_ASSIGNMENT_ID, null) == assignmentId
        }

        prefs.edit().apply {
            if (!isSameSession) {
                remove(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE)
                remove(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING)
                // A break belongs to its session.
                remove(Constants.KEY_TRACKING_PAUSED)
                // Per-site inside/outside state now survives re-registration, so a new
                // session has to clear it here.
                prefs.all.keys.filter { it.startsWith("manual_inside_") }.forEach { remove(it) }
            }
            putString(Constants.KEY_SESSION_ID, sessionId)
            putString(Constants.KEY_WORKER_ID, workerId)
            putString(Constants.KEY_ASSIGNMENT_ID, assignmentId)
            putString(Constants.KEY_COMPANY_ID, companyId)
            putString(Constants.KEY_SUPABASE_URL, supabaseUrl)
            putString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, supabaseKey)
            putString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, geofenceAssignments)
            putString(Constants.KEY_LOCATION_NAME, locationName ?: "")
            apply()
        }

        // Automatic check-out: a new session id gets today's date as its day; a resume keeps it.
        AutoCheckOutManager.onTrackingStart(context, sessionId)

        // Remember the site as used today, so auto check-in doesn't start a second session there.
        AutoCheckInManager.recordSiteVisited(context, assignmentId)

        // Notices a check-out made elsewhere (web, another device). Before the service start, which can throw.
        SessionStateWorker.enqueue(context)

        if (isPaused(context)) {
            // The app calls start() again when it reopens. During a break that must not resume recording.
            Log.d(TAG, "start() during a break: session saved, recording stays paused.")
            return
        }

        val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
            putExtra("geofence_data", geofenceAssignments)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(serviceIntent)
        } else {
            context.startService(serviceIntent)
        }
        Log.d(TAG, "Tracking service started for session $sessionId.")
    }

    /**
     * Stops session tracking and removes its geofences, then arms auto check-in again (if it is
     * switched on) so the next arrival at a site is caught. [onDone] runs after the geofences are gone.
     */
    fun stop(context: Context, onDone: () -> Unit = {}) {
        synchronized(stopLock) {
            context.stopService(Intent(context, PeriodicLocationTrackingService::class.java))
            BackgroundLocationManager.stopPeriodicUpdates(context)
            SessionStateWorker.cancel(context)
            currentSessionId(context)?.takeIf { it.isNotEmpty() }?.let { AutoCheckInDb(context).markEnded(it) }
            val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            // Checking out at a site: no auto check-in there today. These are the sites tracking
            // last saw the worker inside (before the state is cleared below).
            prefs.all.filter { (key, value) -> key.startsWith("manual_inside_") && value == true }
                .keys.forEach { AutoCheckInManager.recordSiteVisited(context, it.removePrefix("manual_inside_")) }
            prefs.edit().clear().apply()
            // Any end of tracking drops the automatic check-out's arrived/exit state.
            AutoCheckOutManager.onTrackingStopped(context)
        }

        LocationServices.getGeofencingClient(context)
            .removeGeofences(geofencePendingIntent(context))
            .addOnCompleteListener {
                // Removing by PendingIntent also removed the auto check-in geofences.
                AutoCheckInStore.setRegisteredGeofenceIds(context, emptyList())
                // Also the site at the current position, in case the arrival there was never
                // confirmed. Before arming, so auto check-in doesn't check in there right away.
                AutoCheckInManager.recordSitesAtLastLocation(context) {
                    AutoCheckInManager.arm(context)
                    onDone()
                }
            }
    }
}
