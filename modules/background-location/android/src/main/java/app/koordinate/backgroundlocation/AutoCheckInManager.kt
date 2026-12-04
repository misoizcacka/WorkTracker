package app.koordinate.backgroundlocation

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.os.Build
import android.text.format.DateFormat
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.google.gson.Gson
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

/**
 * Automatic check-in, run entirely in native code so it works with the app closed or swiped away.
 *
 * 1. arm(): one geofence per upcoming work site, DWELL after 60 s inside. INITIAL_TRIGGER_DWELL also
 *    fires when the worker is already inside when the geofences are registered.
 * 2. handleDwell(): picks today's assignment for that site, confirms the position, writes the session
 *    to SQLite (synced = 0) plus an upload row, starts session tracking, posts a notification and
 *    tries to upload.
 * 3. flushPending(): sends queued check-ins to start_work_session_from_device. Runs from every
 *    SupabaseService.flushPendingEvents(), so the existing triggers (reconnect, tracking service,
 *    app foreground) cover offline check-ins too.
 */
object AutoCheckInManager {
    private const val TAG = "AutoCheckIn"

    private const val DWELL_MS = 60_000
    private const val MAX_SITES = 20
    private const val FIX_TIMEOUT_MS = 10_000L
    private const val MAX_FIX_AGE_MS = 2 * 60 * 1000L
    private const val MAX_ACCURACY_M = 100f
    // Must match c_max_accuracy_allowance in start_work_session_from_device.
    private const val ACCURACY_ALLOWANCE_M = 50f

    private const val CHANNEL_ID = "koordinate_auto_checkin"
    private const val NOTIFICATION_ID_CHECKED_IN = 22001
    private const val NOTIFICATION_ID_FAILED = 22002

    private const val RPC_NAME = "start_work_session_from_device"

    private val checkInMutex = Mutex()
    private val uploadMutex = Mutex()
    private val gson = Gson()

    // ─── Configuration (called from JS) ─────────────────────────────────────

    fun configure(context: Context, config: AutoCheckInConfig) {
        DeviceAuthenticator(context).storeCredentials(config.deviceToken, config.deviceSecret)
        AutoCheckInStore.save(context, config)
        arm(context)
    }

    fun disable(context: Context) {
        AutoCheckInStore.disable(context)
        removeRegisteredGeofences(context) {}
    }

    // ─── Geofences ──────────────────────────────────────────────────────────

    /**
     * Registers the auto check-in geofences. Does nothing while a session is tracked: the tracking
     * service owns the geofences then, and TrackingStarter.stop() calls arm() again at check-out.
     */
    fun arm(context: Context) {
        val config = AutoCheckInStore.config(context)
        if (!AutoCheckInStore.isEnabled(context) || config == null) {
            removeRegisteredGeofences(context) {}
            return
        }
        if (TrackingStarter.isTrackingSession(context)) {
            Log.d(TAG, "arm: a session is being tracked, auto check-in geofences stay off.")
            return
        }
        if (!hasLocationPermission(context)) {
            LocationFileLogger.w(context, "AutoCheckIn", "Not armed: background location permission missing")
            return
        }

        val today = localDate()
        val siteKeys = config.assignments
            .filter { it.assignedDate >= today }
            .sortedBy { it.assignedDate }
            .map { it.siteKey }
            .distinct()
        val sites = siteKeys.mapNotNull { key -> config.sites.firstOrNull { it.key == key } }.take(MAX_SITES)

        removeRegisteredGeofences(context) {
            if (sites.isEmpty()) {
                Log.d(TAG, "arm: no upcoming sites.")
                return@removeRegisteredGeofences
            }
            val fences = sites.map { site ->
                Geofence.Builder()
                    .setRequestId(AutoCheckInStore.GEOFENCE_ID_PREFIX + site.key)
                    .setCircularRegion(site.latitude, site.longitude, site.radius)
                    .setExpirationDuration(Geofence.NEVER_EXPIRE)
                    .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_DWELL)
                    .setLoiteringDelay(DWELL_MS)
                    .build()
            }
            val request = GeofencingRequest.Builder()
                .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_DWELL)
                .addGeofences(fences)
                .build()
            try {
                LocationServices.getGeofencingClient(context)
                    .addGeofences(request, TrackingStarter.geofencePendingIntent(context))
                    .addOnSuccessListener {
                        AutoCheckInStore.setRegisteredGeofenceIds(context, fences.map { it.requestId })
                        LocationFileLogger.i(context, "AutoCheckIn", "Armed: ${fences.size} sites")
                    }
                    .addOnFailureListener { e ->
                        LocationFileLogger.e(context, "AutoCheckIn", "Could not register geofences: ${e.message}")
                    }
            } catch (e: SecurityException) {
                LocationFileLogger.e(context, "AutoCheckIn", "Could not register geofences: ${e.message}")
            }
        }
    }

    private fun removeRegisteredGeofences(context: Context, then: () -> Unit) {
        val ids = AutoCheckInStore.registeredGeofenceIds(context)
        if (ids.isEmpty()) {
            then()
            return
        }
        LocationServices.getGeofencingClient(context).removeGeofences(ids).addOnCompleteListener {
            AutoCheckInStore.setRegisteredGeofenceIds(context, emptyList())
            then()
        }
    }

    private fun hasLocationPermission(context: Context): Boolean {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val background = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
        return fine && background
    }

    // ─── Check-in ───────────────────────────────────────────────────────────

    /** Called by GeofenceBroadcastReceiver for DWELL on an auto check-in geofence. */
    suspend fun handleDwell(context: Context, geofenceIds: List<String>, triggering: Location?) = checkInMutex.withLock {
        val config = AutoCheckInStore.config(context)
        if (!AutoCheckInStore.isEnabled(context) || config == null) return@withLock
        if (TrackingStarter.isTrackingSession(context)) {
            log(context, "Ignored: a session is already being tracked")
            return@withLock
        }
        val db = AutoCheckInDb(context)
        if (isAlreadyCheckedIn(context, db, config.workerId)) {
            log(context, "Ignored: already checked in")
            return@withLock
        }

        // Today's assignment at this site that wasn't worked or tried yet today. After a check-out
        // on site the geofence fires again, and this keeps it from checking the worker back in.
        val today = localDate()
        val siteKeys = geofenceIds.map { it.removePrefix(AutoCheckInStore.GEOFENCE_ID_PREFIX) }.toSet()
        val candidates = config.assignments
            .filter { it.assignedDate == today && it.siteKey in siteKeys }
            .sortedBy { it.sortKey }
        if (candidates.isEmpty()) {
            log(context, "Ignored: no assignment today at ${siteKeys.joinToString()}")
            return@withLock
        }
        val used = db.assignmentIdsUsedOn(config.workerId, today, candidates.map { it.id })
        val assignment = candidates.firstOrNull { it.id !in used }
        if (assignment == null) {
            log(context, "Ignored: today's assignments at this site already have a session")
            return@withLock
        }
        val site = config.sites.firstOrNull { it.key == assignment.siteKey } ?: return@withLock

        // Confirm the position. The dwell location is usually fresh enough; otherwise ask for one.
        val fix = triggering?.takeIf { isUsable(it) } ?: currentFix(context)
        if (fix == null || !isUsable(fix)) {
            log(context, "Not checked in: no accurate position (accuracy ${fix?.accuracy})")
            return@withLock
        }
        if (Constants.isMockLocation(fix)) {
            // Fake GPS: no automatic check-in. The worker can still check in by hand, which flags it.
            log(context, "Not checked in: position comes from a mock location app")
            return@withLock
        }
        val distance = FloatArray(1)
        Location.distanceBetween(fix.latitude, fix.longitude, site.latitude, site.longitude, distance)
        if (distance[0] > site.radius + minOf(fix.accuracy, ACCURACY_ALLOWANCE_M)) {
            log(context, "Not checked in: ${distance[0].toInt()} m from ${site.name}, radius ${site.radius.toInt()} m")
            return@withLock
        }

        // Check again right before writing: the worker may have tapped Check In while we waited for
        // the position. Already checked in means there's nothing to do, and that is fine.
        if (isAlreadyCheckedIn(context, db, config.workerId)) {
            log(context, "Not checked in automatically: already checked in")
            return@withLock
        }

        // Record the check-in locally first, so it survives no signal and a killed process.
        val sessionId = UUID.randomUUID().toString()
        val startMs = System.currentTimeMillis()
        val payload = JSONObject().apply {
            put("id", sessionId)
            put("worker_id", config.workerId)
            put("company_id", config.companyId)
            put("assignment_id", assignment.id)
            put("start_time", AutoCheckInDb.isoUtc(startMs))
            put("local_date", today)
            put("latitude", fix.latitude)
            put("longitude", fix.longitude)
            put("accuracy", fix.accuracy.toDouble())
        }.toString()
        if (!db.insertCheckIn(sessionId, payload, config.companyId, config.workerId, assignment, startMs)) {
            log(context, "Not checked in: could not save the session locally")
            return@withLock
        }
        log(context, "Checked in at ${site.name} (session ${sessionId.take(8)})")
        AutoCheckInEvents.emit(sessionId, "checked_in")

        // Start session tracking with all of today's sites, like the app does at check-in.
        val todaysFences = config.assignments.filter { it.assignedDate == today }.mapNotNull { a ->
            config.sites.firstOrNull { it.key == a.siteKey }?.let { s ->
                GeofenceAssignment(a.id, s.latitude, s.longitude, s.radius, a.refType, if (a.id == assignment.id) "active" else "pending")
            }
        }
        try {
            TrackingStarter.start(
                context, config.workerId, assignment.id, config.companyId,
                config.supabaseUrl, config.supabaseKey, gson.toJson(todaysFences), sessionId, site.name
            )
            // The service replaces all geofences, including ours.
            AutoCheckInStore.setRegisteredGeofenceIds(context, emptyList())
        } catch (e: Exception) {
            // The session is recorded; the app starts tracking for it when it's opened.
            LocationFileLogger.e(context, "AutoCheckIn", "Tracking service could not start: ${e.message}")
        }

        notify(
            context, NOTIFICATION_ID_CHECKED_IN,
            LocalizedStrings.get(context, "autoCheckedInTitle"),
            LocalizedStrings.get(context, "autoCheckedInBody", site.name, DateFormat.getTimeFormat(context).format(Date(startMs)))
        )

        try {
            flushPending(context, SupabaseService(context, config.supabaseUrl, config.supabaseKey, DeviceAuthenticator(context)))
        } catch (e: Exception) {
            Log.w(TAG, "Upload deferred: ${e.message}")
        }
    }

    private fun isUsable(location: Location): Boolean =
        location.hasAccuracy() && location.accuracy <= MAX_ACCURACY_M &&
            System.currentTimeMillis() - location.time <= MAX_FIX_AGE_MS

    private suspend fun currentFix(context: Context): Location? {
        val cts = CancellationTokenSource()
        return try {
            withTimeoutOrNull(FIX_TIMEOUT_MS) {
                LocationServices.getFusedLocationProviderClient(context)
                    .getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token)
                    .await()
            }.also { if (it == null) cts.cancel() }
        } catch (e: SecurityException) {
            null
        } catch (e: Exception) {
            Log.w(TAG, "Location fix failed: ${e.message}")
            null
        }
    }

    // ─── Upload ─────────────────────────────────────────────────────────────

    /** Sends queued check-ins, oldest first. Returns how many the server accepted. */
    suspend fun flushPending(context: Context, service: SupabaseService): Int = uploadMutex.withLock {
        val db = AutoCheckInDb(context)
        var sent = 0
        for (row in db.pending()) {
            val response = service.callSignedRpc(RPC_NAME, row.payload)
            when (response.result) {
                SupabaseService.PushResult.SUCCESS -> {
                    // The function returns "created" or "already_checked_in" (JSON string).
                    if (response.body?.contains("already_checked_in") == true) {
                        // Checked in some other way in the meantime: drop our copy, keep tracking,
                        // say nothing. Not an error.
                        db.markAlreadyCheckedIn(row.id)
                        log(context, "Auto check-in ${row.id.take(8)} dropped: already checked in")
                        AutoCheckInEvents.emit(row.id, "already_checked_in")
                    } else {
                        db.markSynced(row.id)
                        sent++
                        AutoCheckInEvents.emit(row.id, "synced")
                    }
                }
                SupabaseService.PushResult.REJECTED -> {
                    db.markRejected(row.id)
                    onRejected(context, row)
                    AutoCheckInEvents.emit(row.id, "rejected")
                }
                SupabaseService.PushResult.RETRYABLE -> break
            }
        }
        sent
    }

    private fun onRejected(context: Context, row: PendingAutoCheckIn) {
        LocationFileLogger.w(context, "AutoCheckIn", "Server refused auto check-in ${row.id.take(8)}")
        if (TrackingStarter.currentSessionId(context) == row.id) {
            TrackingStarter.stop(context)
        }
        val siteName = AutoCheckInStore.config(context)?.let { c ->
            val siteKey = c.assignments.firstOrNull { it.id == row.assignmentId }?.siteKey
            c.sites.firstOrNull { it.key == siteKey }?.name
        }
        notify(
            context, NOTIFICATION_ID_FAILED,
            LocalizedStrings.get(context, "autoCheckInFailedTitle"),
            LocalizedStrings.get(context, "autoCheckInFailedBody", siteName)
        )
    }

    // ─── Helpers ────────────────────────────────────────────────────────────

    private fun localDate(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    /** Local midnight today, as a UTC timestamp in the same format the sessions use. */
    private fun startOfTodayUtc(): String {
        val cal = java.util.Calendar.getInstance().apply {
            set(java.util.Calendar.HOUR_OF_DAY, 0)
            set(java.util.Calendar.MINUTE, 0)
            set(java.util.Calendar.SECOND, 0)
            set(java.util.Calendar.MILLISECOND, 0)
        }
        return AutoCheckInDb.isoUtc(cal.timeInMillis)
    }

    /** A session is tracked or open on this phone: never create a second one. */
    private fun isAlreadyCheckedIn(context: Context, db: AutoCheckInDb, workerId: String): Boolean =
        TrackingStarter.isTrackingSession(context) || db.hasOpenSession(workerId, startOfTodayUtc())

    private fun log(context: Context, message: String) {
        Log.d(TAG, message)
        LocationFileLogger.i(context, "AutoCheckIn", message)
    }

    private fun notify(context: Context, id: Int, title: String, body: String) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, LocalizedStrings.get(context, "autoCheckInChannel"), NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            Log.w(TAG, "Notification permission not granted, skipping notification.")
            return
        }
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
        val contentIntent = launchIntent?.let {
            PendingIntent.getActivity(context, id, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }
        val iconResId = context.resources.getIdentifier("ic_launcher", "mipmap", context.packageName)
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(if (iconResId != 0) iconResId else android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .apply { if (contentIntent != null) setContentIntent(contentIntent) }
            .build()
        try {
            manager.notify(id, notification)
        } catch (e: SecurityException) {
            Log.w(TAG, "Could not post notification: ${e.message}")
        }
    }
}
