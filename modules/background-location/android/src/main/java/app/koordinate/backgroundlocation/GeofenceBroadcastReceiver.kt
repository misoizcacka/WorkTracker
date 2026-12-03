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
import kotlinx.coroutines.launch

class GeofenceBroadcastReceiver : BroadcastReceiver() {
    private val TAG = "GeofenceReceiver"

    companion object {
        // Shared scope for all geofence events — outlives individual receiver instances
        // (BroadcastReceiver is reinstantiated per event) but is bounded to the process.
        // SupervisorJob means one failed event doesn't cancel other in-flight events.
        private val receiverScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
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

        Log.d(TAG, "Transition: $transition, IDs: $triggeringIds at $lat, $lon")

        if (transition == Geofence.GEOFENCE_TRANSITION_ENTER || transition == Geofence.GEOFENCE_TRANSITION_EXIT) {
            val sharedPrefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            
            // Check if this is passive monitoring (auto check-in) or active tracking
            val isPassiveMonitoring = sharedPrefs.getBoolean(Constants.KEY_IS_PASSIVE_MONITORING, false)
            
            if (isPassiveMonitoring) {
                // Handle passive monitoring transition (auto check-in)
                handlePassiveMonitoringTransition(context, transition, triggeringIds, location, sharedPrefs)
                return
            }
            
            // Active tracking logic continues below...
            val workerId = sharedPrefs.getString(Constants.KEY_WORKER_ID, null)
            val companyId = sharedPrefs.getString(Constants.KEY_COMPANY_ID, null)
            val supabaseUrl = sharedPrefs.getString(Constants.KEY_SUPABASE_URL, null)
            val supabaseKey = sharedPrefs.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)

            if (workerId == null || companyId == null || supabaseUrl == null || supabaseKey == null) {
                Log.e(TAG, "Missing configuration in GeofenceBroadcastReceiver. Skipping event.")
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
                            Log.w(TAG, "⚠️ Geofence $eventType blocked by quality check: $qualityInfo")
                            LocationFileLogger.w(
                                context,
                                "Geofence",
                                "⚠️ Geofence $eventType blocked: quality check failed (got: $qualityInfo)"
                            )
                            
                            // CRITICAL FIX: For EXIT events, trigger EXIT_PENDING mode to verify with GPS
                            // instead of just ignoring the exit signal
                            if (transition == Geofence.GEOFENCE_TRANSITION_EXIT) {
                                Log.d(TAG, "🔍 Poor quality exit signal - triggering EXIT_PENDING mode for GPS verification")
                                LocationFileLogger.w(
                                    context,
                                    "Geofence",
                                    "🔍 Possible exit detected (low quality signal) → activating EXIT_PENDING mode for GPS verification"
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
                    
                    // Switch tracking mode in the service
                    val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
                        action = if (transition == Geofence.GEOFENCE_TRANSITION_ENTER) 
                            Constants.ACTION_STOP_ACTIVE_TRACKING 
                        else 
                            Constants.ACTION_START_ACTIVE_TRACKING
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        context.startForegroundService(serviceIntent)
                    } else {
                        context.startService(serviceIntent)
                    }

                    // Synchronize manual fallback flags and filter geofences
                    val editor = sharedPrefs.edit()
                    // A confirmed transition ends any pending exit verification. A stale flag made the
                    // service skip EXIT_PENDING on the next possible exit.
                    editor.putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)
                    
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
                            Log.w(TAG, "⚠️ Exit event triggered for geofences never entered: $triggeringIds. Ignoring.")
                            LocationFileLogger.w(
                                context,
                                "Geofence",
                                "⚠️ Exit blocked: worker never entered geofences $triggeringIds"
                            )
                            return@launch  // Don't send any events
                        }
                        
                        // Update flags only for geofences we're actually exiting
                        wasInside.forEach { editor.putBoolean("manual_inside_$it", false) }
                        
                        // Update global flag: still inside if ANY geofence remains active
                        val stillInsideAny = triggeringIds.any { id ->
                            sharedPrefs.getBoolean("manual_inside_$id", false) && id !in wasInside
                        }
                        editor.putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, stillInsideAny)
                        
                        wasInside
                    }
                    
                    editor.apply()

                    validIds.forEach { id ->
                        BackgroundLocationManager.sendGeofenceTransitionEvent(
                            context, id, eventType, workerId, companyId, lat, lon, supabaseService, Constants.eventTimeFor(location), Constants.isMockLocation(location)
                        )
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Error handling geofence transition: ${e.message}")
                } finally {
                    pendingResult.finish()
                }
            }
        }
    }

    /**
     * Handle geofence transitions during passive monitoring (auto check-in mode).
     * This inserts enter_geofence/exit_geofence events into location_events table
     * WITHOUT starting active GPS tracking. The React Native layer polls this table
     * and triggers auto check-in after 60s verification delay.
     */
    private fun handlePassiveMonitoringTransition(
        context: Context,
        transition: Int,
        triggeringIds: List<String>,
        location: android.location.Location?,
        sharedPrefs: android.content.SharedPreferences
    ) {
        val workerId = sharedPrefs.getString(Constants.KEY_WORKER_ID, null)
        if (workerId == null) {
            Log.e(TAG, "Passive monitoring: workerId is null")
            return
        }

        // For passive monitoring, we insert events locally (React Native will sync them)
        val eventType = if (transition == Geofence.GEOFENCE_TRANSITION_ENTER) "enter_geofence" else "exit_geofence"
        val lat = location?.latitude ?: 0.0
        val lon = location?.longitude ?: 0.0
        val timestamp = Constants.eventTimeFor(location)
        
        Log.d(TAG, "✅ Passive monitoring $eventType for ${triggeringIds.joinToString()} - will trigger auto check-in after 60s verification")
        LocationFileLogger.i(
            context,
            "Geofence",
            "🟢 PASSIVE $eventType for ${triggeringIds.firstOrNull()?.take(8)} - awaiting auto check-in"
        )

        // Insert events into local database (React Native will poll and handle auto check-in)
        val dbHelper = LocationDbHelper(context)
        triggeringIds.forEach { assignmentId ->
            val eventId = java.util.UUID.randomUUID().toString()
            val event = LocationEventRecord(
                id = eventId,
                createdAt = timestamp,
                companyId = "", // Will be filled by React Native during auto check-in
                workerId = workerId,
                assignmentId = assignmentId,
                type = eventType,
                latitude = lat,
                longitude = lon,
                notes = "Passive monitoring $eventType - awaiting auto check-in",
                synced = false
            )
            dbHelper.insertEvent(event)
        }

        Log.d(TAG, "Passive monitoring: Inserted ${triggeringIds.size} $eventType events into local database")
    }
}
