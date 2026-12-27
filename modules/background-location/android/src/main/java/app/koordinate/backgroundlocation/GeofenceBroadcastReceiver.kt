package app.koordinate.backgroundlocation

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofenceStatusCodes
import com.google.android.gms.location.GeofencingEvent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class GeofenceBroadcastReceiver : BroadcastReceiver() {
    private val TAG = "GeofenceReceiver"

    companion object {
        // Shared scope for all geofence events - outlives individual receiver instances
        // (BroadcastReceiver is reinstantiated per event) but is bounded to the process.
        // SupervisorJob means one failed event doesn't cancel other in-flight events.
        private val receiverScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        // Time the receiver waits for the uploads, so goAsync() stays well under the ~10 s limit.
        private const val SEND_BUDGET_MS = 8_000L

        /** IDs of the session geofences the service registered (today's active assignments). */
        private fun registeredSessionFenceIds(prefs: android.content.SharedPreferences): List<String> = try {
            val json = prefs.getString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, null)
            if (json == null) emptyList() else {
                val type = object : com.google.gson.reflect.TypeToken<List<GeofenceAssignment>>() {}.type
                com.google.gson.Gson().fromJson<List<GeofenceAssignment>>(json, type)
                    .filter { it.status != "completed" }
                    .map { it.id }
            }
        } catch (e: Exception) {
            emptyList()
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val geofencingEvent = GeofencingEvent.fromIntent(intent)
        if (geofencingEvent == null) {
            Log.e(TAG, "onReceive: GeofencingEvent is null")
            return
        }

        if (geofencingEvent.hasError()) {
            val errorCode = geofencingEvent.errorCode
            val errorMessage = GeofenceStatusCodes.getStatusCodeString(errorCode)
            Log.e(TAG, "Geofence Error $errorCode: $errorMessage")
            return
        }

        val transition = geofencingEvent.geofenceTransition
        val triggeringIds = geofencingEvent.triggeringGeofences?.map { it.requestId } ?: emptyList()
        val location = geofencingEvent.triggeringLocation
        val lat = location?.latitude ?: 0.0
        val lon = location?.longitude ?: 0.0

        Log.d(TAG, "Transition: $transition, IDs: $triggeringIds")

        // Auto check-in geofences (registered by AutoCheckInManager, IDs start with "auto:").
        // Only DWELL is registered for them: the worker has been inside for 60 seconds. Start the
        // tracking service right away: a geofence event allows a foreground service start from the
        // background, and the service then has time to confirm the position.
        val autoCheckInIds = triggeringIds.filter { it.startsWith(AutoCheckInStore.GEOFENCE_ID_PREFIX) }
        if (autoCheckInIds.isNotEmpty()) {
            if (transition == Geofence.GEOFENCE_TRANSITION_DWELL) {
                if (!AutoCheckInManager.isWorthChecking(context, autoCheckInIds)) {
                    Log.d(TAG, "Auto check-in DWELL ignored: off, already checked in, or nothing to do at this site today.")
                    return
                }
                val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
                    action = Constants.ACTION_AUTO_CHECKIN
                    putExtra(Constants.EXTRA_AUTO_CHECKIN_IDS, autoCheckInIds.toTypedArray())
                    if (location != null) putExtra(Constants.EXTRA_AUTO_CHECKIN_LOCATION, location)
                }
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        context.startForegroundService(serviceIntent)
                    } else {
                        context.startService(serviceIntent)
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Auto check-in: could not start the service: ${e.message}")
                    LocationFileLogger.e(context, "AutoCheckIn", "Could not start the service for auto check-in: ${e.message}")
                }
            }
            return
        }

        if (transition == Geofence.GEOFENCE_TRANSITION_ENTER || transition == Geofence.GEOFENCE_TRANSITION_EXIT) {
            val sharedPrefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)

            val workerId = sharedPrefs.getString(Constants.KEY_WORKER_ID, null)
            val companyId = sharedPrefs.getString(Constants.KEY_COMPANY_ID, null)
            val supabaseUrl = sharedPrefs.getString(Constants.KEY_SUPABASE_URL, null)
            val supabaseKey = sharedPrefs.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)

            if (workerId == null || companyId == null || supabaseUrl == null || supabaseKey == null) {
                Log.e(TAG, "Missing configuration in GeofenceBroadcastReceiver. Skipping event.")
                return
            }
            if (TrackingStarter.isPaused(context)) {
                Log.d(TAG, "Session is on a break. Skipping event.")
                return
            }

            val supabaseService = SupabaseService(context, supabaseUrl, supabaseKey, DeviceAuthenticator(context))
            val pendingResult = goAsync()

            receiverScope.launch {
                try {
                    val eventType = if (transition == Geofence.GEOFENCE_TRANSITION_ENTER) "enter_geofence" else "exit_geofence"
                    
                    // Validate location quality before accepting geofence transitions
                    // Same hybrid policy as PeriodicLocationTrackingService:
                    // - ENTER: Accept GPS or high-quality WiFi
                    // - EXIT: Accept GPS medium quality OR high-quality WiFi when clearly outside
                    if (location != null) {
                        val qualityResult = Constants.getLocationQuality(location)
                        
                        val canTriggerTransition = if (qualityResult != null) {
                            if (transition == Geofence.GEOFENCE_TRANSITION_ENTER) {
                                // ENTER: Allow GPS or high-quality WiFi
                                val isGPS = qualityResult.source == LocationSource.GPS_HIGH_QUALITY || 
                                            qualityResult.source == LocationSource.GPS_MEDIUM_QUALITY
                                val isGoodWiFi = qualityResult.trustScore >= 60
                                isGPS || isGoodWiFi
                            } else {
                                // EXIT: Accept GPS medium quality (60%) OR high-quality WiFi
                                // Note: We don't have geofence radius here, so we accept WiFi at trust >= 60
                                val isGPS = qualityResult.source == LocationSource.GPS_HIGH_QUALITY || 
                                            qualityResult.source == LocationSource.GPS_MEDIUM_QUALITY
                                val isGoodWiFi = qualityResult.trustScore >= 60
                                isGPS || isGoodWiFi
                            }
                        } else {
                            false // Reject if quality is too poor
                        }
                        
                        if (!canTriggerTransition) {
                            val qualityInfo = qualityResult?.let { "${it.source.label}, trust: ${it.trustScore}%" } ?: "too poor quality"
                            Log.w(TAG, "Geofence $eventType blocked by quality check: $qualityInfo")
                            LocationFileLogger.w(
                                context,
                                "Geofence",
                                "Geofence $eventType blocked: quality check failed (got: $qualityInfo)"
                            )
                            
                            // CRITICAL FIX: For EXIT events, trigger EXIT_PENDING mode to verify with GPS
                            // instead of just ignoring the exit signal
                            if (transition == Geofence.GEOFENCE_TRANSITION_EXIT) {
                                Log.d(TAG, "Poor quality exit signal - triggering EXIT_PENDING mode for GPS verification")
                                LocationFileLogger.w(
                                    context,
                                    "Geofence",
                                    "Possible exit detected (low quality signal) -> activating EXIT_PENDING mode for GPS verification"
                                )
                                
                                // Switch to EXIT_PENDING mode to force HIGH_ACCURACY GPS verification
                                sharedPrefs.edit()
                                    .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, true)
                                    .apply()
                                
                                val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
                                    action = "EXIT_PENDING"  // Signal the service to enter EXIT_PENDING mode
                                }
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                    context.startForegroundService(serviceIntent)
                                } else {
                                    context.startService(serviceIntent)
                                }
                            }
                            
                            return@launch  // Don't send the event yet (wait for GPS confirmation)
                        }
                    }
                    
                    // Synchronize manual fallback flags and filter geofences
                    val editor = sharedPrefs.edit()
                    // A confirmed transition ends any pending exit verification. A stale flag made the
                    // service skip EXIT_PENDING on the next possible exit.
                    editor.putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)

                    // Still inside ANY registered session geofence after this transition?
                    var stillInsideAny = true

                    // Filter triggeringIds based on enter/exit state
                    val validIds = if (transition == Geofence.GEOFENCE_TRANSITION_ENTER) {
                        // For ENTER: fire for all geofences (worker is entering)
                        editor.putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, true)
                        triggeringIds.forEach { editor.putBoolean("manual_inside_$it", true) }
                        triggeringIds
                    } else {
                        // For EXIT: ONLY fire for geofences the worker actually entered
                        val wasInside = triggeringIds.filter { id ->
                            sharedPrefs.getBoolean("manual_inside_$id", false)
                        }

                        if (wasInside.isEmpty()) {
                            Log.w(TAG, "Exit event triggered for geofences never entered: $triggeringIds. Ignoring.")
                            LocationFileLogger.w(
                                context,
                                "Geofence",
                                "Exit blocked: worker never entered geofences $triggeringIds"
                            )
                            return@launch  // Don't send any events
                        }

                        // Update flags only for geofences we're actually exiting
                        wasInside.forEach { editor.putBoolean("manual_inside_$it", false) }

                        // Update global flag: still inside if ANY other registered session fence
                        // (not only the triggering ones) is still marked inside.
                        stillInsideAny = registeredSessionFenceIds(sharedPrefs).any { id ->
                            id !in wasInside && sharedPrefs.getBoolean("manual_inside_$id", false)
                        }
                        editor.putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, stillInsideAny)

                        wasInside
                    }

                    editor.apply()

                    // Switch tracking mode in the service: PASSIVE on enter, or on an exit while the
                    // worker is still inside another of today's sites; ACTIVE otherwise.
                    val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
                        action = if (transition == Geofence.GEOFENCE_TRANSITION_ENTER || stillInsideAny)
                            Constants.ACTION_STOP_ACTIVE_TRACKING
                        else
                            Constants.ACTION_START_ACTIVE_TRACKING
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        context.startForegroundService(serviceIntent)
                    } else {
                        context.startService(serviceIntent)
                    }

                    // One send per geofence, concurrently. Each row is stored in SQLite before its
                    // upload, so after SEND_BUDGET_MS the broadcast finishes anyway: unfinished uploads
                    // keep running in receiverScope, or the queue retries them later.
                    val eventTime = Constants.eventTimeFor(location)
                    val isMock = Constants.isMockLocation(location)
                    val sends = validIds.map { id ->
                        receiverScope.launch {
                            BackgroundLocationManager.sendGeofenceTransitionEvent(
                                context, id, eventType, workerId, companyId, lat, lon, supabaseService, eventTime, isMock
                            )
                        }
                    }
                    if (withTimeoutOrNull(SEND_BUDGET_MS) { sends.joinAll() } == null) {
                        Log.w(TAG, "Geofence sends still running after ${SEND_BUDGET_MS / 1000}s; finishing the broadcast.")
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Error handling geofence transition: ${e.message}")
                } finally {
                    pendingResult.finish()
                }
            }
        }
    }
}
