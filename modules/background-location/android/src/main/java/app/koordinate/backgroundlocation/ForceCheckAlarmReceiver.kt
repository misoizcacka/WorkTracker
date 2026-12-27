package app.koordinate.backgroundlocation

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.Location
import android.util.Log
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Independent AlarmManager-based force-check receiver.
 * Fires every 5 minutes during PASSIVE mode to wake device from Doze
 * and verify worker is still inside geofence using HIGH_ACCURACY GPS.
 * 
 * This bypasses Android Doze Mode restrictions that block FusedLocationProvider updates.
 */
class ForceCheckAlarmReceiver : BroadcastReceiver() {
    
    companion object {
        private const val TAG = "ForceCheckAlarm"
    }
    
    override fun onReceive(context: Context, intent: Intent) {
        // No wake lock: goAsync() below keeps the device awake until pendingResult.finish().
        Log.d(TAG, "Force-check alarm fired - waking device to verify geofence state")
        LocationFileLogger.i(context, "ForceCheck", "Periodic force-check alarm fired")

        val sharedPrefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)

        if (TrackingStarter.isPaused(context)) {
            LocationFileLogger.d(context, "ForceCheck", "Skipped - on a break")
            ForceCheckAlarmScheduler.cancelAlarm(context)
            return
        }
        // Check if we're still in PASSIVE mode
        val isInsideGeofence = sharedPrefs.getBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, false)
        if (!isInsideGeofence) {
            Log.d(TAG, "Not in PASSIVE mode - skipping force-check")
            LocationFileLogger.d(context, "ForceCheck", "Skipped - not in PASSIVE mode")
            ForceCheckAlarmScheduler.cancelAlarm(context)
            return
        }
        // The service got a fused fix recently and checks it itself: no extra high-accuracy fix.
        val sinceFusedMs = System.currentTimeMillis() - sharedPrefs.getLong(Constants.KEY_LAST_FUSED_EVENT_TIME, 0L)
        if (sinceFusedMs in 0 until Constants.PERIODIC_FORCE_CHECK_INTERVAL_MS) {
            LocationFileLogger.d(context, "ForceCheck", "Skipped - fused fix ${sinceFusedMs / 1000}s ago")
            ForceCheckAlarmScheduler.scheduleNextAlarm(context)
            return
        }

        // Perform force-check in background coroutine
        val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
        val pendingResult = goAsync() // Keep receiver alive for async work

        scope.launch {
            try {
                performForceCheck(context, sharedPrefs)
            } catch (e: Exception) {
                Log.e(TAG, "Error in force-check: ${e.message}", e)
                LocationFileLogger.e(context, "ForceCheck", "Error: ${e.message}")
            } finally {
                // Reschedule next alarm
                ForceCheckAlarmScheduler.scheduleNextAlarm(context)
                pendingResult.finish()
            }
        }
    }
    
    private suspend fun performForceCheck(context: Context, sharedPrefs: android.content.SharedPreferences) {
        val fusedLocationClient = LocationServices.getFusedLocationProviderClient(context)
        
        // Force HIGH_ACCURACY GPS request with 10-second timeout
        val location = withTimeoutOrNull(10_000L) {
            try {
                fusedLocationClient.getCurrentLocation(
                    Priority.PRIORITY_HIGH_ACCURACY,
                    null
                ).await()
            } catch (e: SecurityException) {
                Log.e(TAG, "Location permission denied: ${e.message}")
                null
            } catch (e: Exception) {
                Log.e(TAG, "Error getting location: ${e.message}")
                null
            }
        }
        
        if (location == null) {
            Log.w(TAG, " GPS timeout after 10s - no fresh location available")
            LocationFileLogger.w(context, "ForceCheck", "GPS timeout - no location")
            return
        }
        
        // Validate location quality
        val quality = Constants.getLocationQuality(location)
        if (quality == null || quality.trustScore < 60) {
            Log.w(TAG, " Location quality too low (trust: ${quality?.trustScore}%) - rejecting")
            LocationFileLogger.w(context, "ForceCheck", "Low quality: trust ${quality?.trustScore}%")
            return
        }
        
        Log.d(TAG, " Got HIGH_ACCURACY location (accuracy: ${location.accuracy.toInt()}m, trust: ${quality.trustScore}%)")
        LocationFileLogger.i(
            context,
            "ForceCheck",
            "Location: ${location.latitude}, ${location.longitude} | Accuracy: ${location.accuracy.toInt()}m | Trust: ${quality.trustScore}%"
        )
        
        // Check distance to current geofence
        val currentAssignmentId = sharedPrefs.getString(Constants.KEY_ASSIGNMENT_ID, null)
        if (currentAssignmentId == null) {
            Log.w(TAG, "No active assignment - cannot verify geofence")
            return
        }
        
        // Load active assignments from shared prefs
        val assignmentsJson = sharedPrefs.getString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, null)
        if (assignmentsJson == null) {
            Log.w(TAG, "No geofence assignments found")
            return
        }
        
        val assignments = try {
            com.google.gson.Gson().fromJson<List<GeofenceAssignment>>(
                assignmentsJson,
                object : com.google.gson.reflect.TypeToken<List<GeofenceAssignment>>() {}.type
            )
        } catch (e: Exception) {
            Log.e(TAG, "Failed to parse assignments JSON: ${e.message}")
            emptyList()
        }
        
        // Inside = inside ANY of the session's active geofences (any of today's sites), same as the service.
        val activeFences = assignments.filter { it.status != "completed" }
        if (activeFences.isEmpty()) {
            Log.w(TAG, "No active geofences in the list")
            return
        }
        val nearest = activeFences.minByOrNull { fence ->
            location.distanceTo(Location("geofence").apply { latitude = fence.latitude; longitude = fence.longitude }) - fence.radius
        }!!
        val distance = location.distanceTo(Location("geofence").apply {
            latitude = nearest.latitude
            longitude = nearest.longitude
        })
        val isInside = activeFences.any { fence ->
            location.distanceTo(Location("geofence").apply { latitude = fence.latitude; longitude = fence.longitude }) <= fence.radius
        }

        Log.d(TAG, "Nearest geofence: ${distance.toInt()}m (radius: ${nearest.radius.toInt()}m) - ${if (isInside) "INSIDE" else "OUTSIDE"}")
        LocationFileLogger.i(
            context,
            "ForceCheck",
            "Nearest site: ${distance.toInt()}m | Radius: ${nearest.radius.toInt()}m | Status: ${if (isInside) "INSIDE" else "OUTSIDE"}"
        )
        
        if (!isInside) {
            // Worker has left geofence! Trigger EXIT_PENDING mode
            Log.w(TAG, " FORCE-CHECK DETECTED EXIT: Worker is outside geofence!")
            LocationFileLogger.w(context, "ForceCheck", " EXIT DETECTED - Triggering EXIT_PENDING mode")
            
            // Update shared prefs
            sharedPrefs.edit()
                .putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, false)
                .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, true)
                .apply()
            
            // Notify service to switch to EXIT_PENDING mode
            val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
                action = "FORCE_CHECK_EXIT_DETECTED"
                putExtra("latitude", location.latitude)
                putExtra("longitude", location.longitude)
                putExtra("accuracy", location.accuracy)
            }
            
            try {
                context.startService(serviceIntent)
                Log.d(TAG, "Sent EXIT_PENDING trigger to service")
            } catch (e: Exception) {
                Log.e(TAG, "Failed to start service: ${e.message}")
            }
            
            // Cancel future force-check alarms (EXIT_PENDING mode will take over)
            ForceCheckAlarmScheduler.cancelAlarm(context)
        } else {
            Log.d(TAG, " Worker still inside geofence - continuing PASSIVE mode")
            LocationFileLogger.d(context, "ForceCheck", " Still inside - PASSIVE continues")
        }
    }
}
