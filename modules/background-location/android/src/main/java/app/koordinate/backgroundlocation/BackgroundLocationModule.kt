package app.koordinate.backgroundlocation

import android.content.Intent
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.Promise
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import android.Manifest
import android.util.Log
import android.content.Context
import com.google.android.gms.location.LocationServices
import android.app.PendingIntent
import com.google.gson.Gson
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import android.os.PowerManager
import android.net.Uri
import android.provider.Settings

// Re-adding the missing data classes
data class GeofenceAssignment(
    val id: String,
    val latitude: Double,
    val longitude: Double,
    val radius: Float,
    val type: String,
    val status: String
)

data class SupabaseConfig(
    val url: String,
    val key: String,
    val locationName: String? = null,
    val sessionId: String? = null
)

class BackgroundLocationModule : Module() {

    // Coroutine scope tied to this module instance — cancelled when the module is destroyed.
    private val moduleJob = SupervisorJob()
    private val moduleScope = CoroutineScope(Dispatchers.IO + moduleJob)

    private fun getGeofencePendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            setPackage(context.packageName)
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        
        return PendingIntent.getBroadcast(
            context,
            Constants.GEOFENCE_PENDING_INTENT_REQUEST_CODE,
            intent,
            flags
        )
    }

    override fun definition() = ModuleDefinition {
        Name("BackgroundLocation")

        AsyncFunction("start") { workerId: String, assignmentId: String, companyId: String, supabaseConfig: String, deviceToken: String, deviceSecret: String, geofenceAssignments: String, promise: Promise ->
            val reactContext = appContext.reactContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "React Application Context is null.", null)
                return@AsyncFunction
            }
            val context = reactContext.applicationContext

            val parsedSupabaseConfig = Gson().fromJson(supabaseConfig, SupabaseConfig::class.java)
            DeviceAuthenticator(context).storeCredentials(deviceToken, deviceSecret)

            val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (!hasFine) {
                promise.reject("PERMISSION_DENIED", "ACCESS_FINE_LOCATION not granted.", null)
                return@AsyncFunction
            }

            val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            // A different work session means a new check-in. Don't inherit the previous
            // session's inside/outside state or EXIT_PENDING flag, even if stop() was never
            // called for it (e.g. the shift was ended while the app was closed). The session ID
            // also catches a new check-in to the same assignment; without it, fall back to
            // comparing worker and assignment.
            val sessionId = parsedSupabaseConfig.sessionId.orEmpty()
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
                    // Per-site inside/outside state now survives re-registration, so a new
                    // session has to clear it here.
                    prefs.all.keys.filter { it.startsWith("manual_inside_") }.forEach { remove(it) }
                }
                putString(Constants.KEY_SESSION_ID, sessionId)
                putString(Constants.KEY_WORKER_ID, workerId)
                putString(Constants.KEY_ASSIGNMENT_ID, assignmentId)
                putString(Constants.KEY_COMPANY_ID, companyId)
                putString(Constants.KEY_SUPABASE_URL, parsedSupabaseConfig.url)
                putString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, parsedSupabaseConfig.key)
                putString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, geofenceAssignments)
                putString(Constants.KEY_LOCATION_NAME, parsedSupabaseConfig.locationName ?: "")
                apply()
            }
            
            val serviceIntent = Intent(context, PeriodicLocationTrackingService::class.java).apply {
                putExtra("geofence_data", geofenceAssignments)
            }
            
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent)
            } else {
                context.startService(serviceIntent)
            }
            
            Log.d("BackgroundLocationModule", "Tracking service started with geofence data.")
            promise.resolve(Unit)
        }

        AsyncFunction("getDiagnostics") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }

            moduleScope.launch {
                try {
                    val sharedPrefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)

                    // Service liveness — read the in-process AtomicBoolean flag
                    val serviceRunning = PeriodicLocationTrackingService.isRunning.get()

                    // WorkManager state
                    val workInfos = androidx.work.WorkManager.getInstance(context)
                        .getWorkInfosForUniqueWork("LocationUpdateUniqueWork")
                        .get() // blocking get — we're on Dispatchers.IO
                    val workManagerState = workInfos.firstOrNull()?.state?.name ?: "NOT_SCHEDULED"

                    // Last location from FusedLocationProvider
                    val fusedClient = com.google.android.gms.location.LocationServices
                        .getFusedLocationProviderClient(context)
                    val lastLocation = try {
                        fusedClient.lastLocation.await()
                    } catch (e: Exception) { null }

                    val nowMs = System.currentTimeMillis()
                    val lastLatitude = lastLocation?.latitude
                    val lastLongitude = lastLocation?.longitude
                    val lastLocationAgeSeconds = lastLocation?.let { (nowMs - it.time) / 1000L }
                    val lastLocationAccuracyMeters = lastLocation?.accuracy

                    // Geofences registered
                    val geofenceJson = sharedPrefs.getString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, null)
                    val geofenceCount = if (geofenceJson != null) {
                        try {
                            val type = object : com.google.gson.reflect.TypeToken<List<GeofenceAssignment>>() {}.type
                            val list: List<GeofenceAssignment> = Gson().fromJson(geofenceJson, type)
                            list.size
                        } catch (e: Exception) { 0 }
                    } else 0

                    // Tracking mode — read from prefs
                    val isInsideGeofence = sharedPrefs.getBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, false)
                    val trackingMode = if (isInsideGeofence) "PASSIVE" else "ACTIVE"

                    // Active session info
                    val workerId = sharedPrefs.getString(Constants.KEY_WORKER_ID, null)
                    val assignmentId = sharedPrefs.getString(Constants.KEY_ASSIGNMENT_ID, null)

                    // Unsynced native events count
                    val locationDbHelper = LocationDbHelper(context)
                    val unsyncedCount = locationDbHelper.getUnsyncedEvents(limit = 500).size

                    val result = mapOf(
                        "serviceRunning" to serviceRunning,
                        "workManagerState" to workManagerState,
                        "trackingMode" to trackingMode,
                        "geofenceCount" to geofenceCount,
                        "lastLatitude" to (lastLatitude ?: 0.0),
                        "lastLongitude" to (lastLongitude ?: 0.0),
                        "lastLocationAgeSeconds" to (lastLocationAgeSeconds ?: -1L),
                        "lastLocationAccuracyMeters" to (lastLocationAccuracyMeters ?: -1f),
                        "hasActiveSession" to (workerId != null),
                        "workerId" to (workerId ?: ""),
                        "assignmentId" to (assignmentId ?: ""),
                        "unsyncedNativeEventCount" to unsyncedCount,
                    )
                    promise.resolve(result)
                } catch (e: Exception) {
                    promise.reject("DIAGNOSTICS_ERROR", "Failed to get diagnostics: ${e.message}", e)
                }
            }
        }

        AsyncFunction("flushPendingEvents") { supabaseUrl: String?, supabaseKey: String?, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            val sharedPrefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            // Use prefs-stored URL/key if available, fall back to the values passed from JS
            // (JS always has EXPO_PUBLIC_SUPABASE_URL/KEY from env even after session ends)
            val resolvedUrl = sharedPrefs.getString(Constants.KEY_SUPABASE_URL, null) ?: supabaseUrl
            val resolvedKey = sharedPrefs.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null) ?: supabaseKey
            if (resolvedUrl == null || resolvedKey == null) {
                promise.resolve(0) // No config at all, can't flush
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    val supabaseService = SupabaseService(context, resolvedUrl, resolvedKey, DeviceAuthenticator(context))
                    val flushed = supabaseService.flushPendingEvents()
                    promise.resolve(flushed)
                } catch (e: Exception) {
                    promise.reject("FLUSH_ERROR", "Failed to flush pending events: ${e.message}", e)
                }
            }
        }

        AsyncFunction("stop") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            
            // Stop the service and clear prefs immediately — these are synchronous and safe.
            context.stopService(Intent(context, PeriodicLocationTrackingService::class.java))
            BackgroundLocationManager.stopPeriodicUpdates(context)
            context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE).edit().clear().apply()

            // Resolve the promise only after the async geofence removal has completed
            // so a rapid stop() → start() sequence doesn't race with old geofences still registered.
            LocationServices.getGeofencingClient(context)
                .removeGeofences(getGeofencePendingIntent(context))
                .addOnCompleteListener {
                    // Resolve regardless of success/failure — the service is already stopped.
                    promise.resolve(Unit)
                }
        }
        
        // === File Logging Functions ===
        
        AsyncFunction("exportLogs") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            
            try {
                val logs = LocationFileLogger.getLogsAsString(context)
                promise.resolve(logs)
            } catch (e: Exception) {
                promise.reject("EXPORT_ERROR", "Failed to export logs: ${e.message}", e)
            }
        }
        
        AsyncFunction("getRecentLogs") { lines: Int?, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            
            try {
                val logs = LocationFileLogger.getRecentLogs(context, lines ?: 100)
                promise.resolve(logs)
            } catch (e: Exception) {
                promise.reject("EXPORT_ERROR", "Failed to get recent logs: ${e.message}", e)
            }
        }
        
        AsyncFunction("clearLogs") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            
            try {
                LocationFileLogger.clearLogs(context)
                promise.resolve(Unit)
            } catch (e: Exception) {
                promise.reject("CLEAR_ERROR", "Failed to clear logs: ${e.message}", e)
            }
        }
        
        AsyncFunction("getLogStats") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            
            try {
                val stats = LocationFileLogger.getLogStats(context)
                promise.resolve(stats)
            } catch (e: Exception) {
                promise.reject("STATS_ERROR", "Failed to get log stats: ${e.message}", e)
            }
        }
        
        // === Battery Optimization Functions ===
        
        Function("isBatteryOptimizationDisabled") {
            val context = appContext.reactContext?.applicationContext ?: return@Function false
            
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
                return@Function powerManager.isIgnoringBatteryOptimizations(context.packageName)
            }
            // Pre-Marshmallow doesn't have battery optimization
            return@Function true
        }
        
        Function("getDeviceManufacturer") {
            return@Function Build.MANUFACTURER
        }
        
        AsyncFunction("openBatteryOptimizationSettings") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    // The direct "Allow?" dialog (ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS) needs the
                    // REQUEST_IGNORE_BATTERY_OPTIMIZATIONS permission, which Google Play only allows for a few
                    // app types. Without it the dialog closes immediately and nothing happens. So use the
                    // dialog only if the permission is granted, otherwise open the battery optimization list,
                    // where the worker picks the app and chooses "Don't optimize". That needs no permission.
                    val canRequestDirectly = ContextCompat.checkSelfPermission(
                        context, Manifest.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS
                    ) == PackageManager.PERMISSION_GRANTED
                    val intent = if (canRequestDirectly) {
                        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                            data = Uri.parse("package:${context.packageName}")
                        }
                    } else {
                        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                    }.apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
                    context.startActivity(intent)
                    promise.resolve(true)
                } else {
                    promise.resolve(false)
                }
            } catch (e: Exception) {
                // Fallback: open app settings if direct intent fails
                try {
                    val fallbackIntent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                        data = Uri.parse("package:${context.packageName}")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    context.startActivity(fallbackIntent)
                    promise.resolve(true)
                } catch (fallbackError: Exception) {
                    promise.reject("SETTINGS_ERROR", "Failed to open settings: ${fallbackError.message}", fallbackError)
                }
            }
        }

        // ─── Passive Geofence Monitoring (Auto Check-In) ────────────────────────

        AsyncFunction("startGeofenceMonitoring") { workerId: String, geofencesJson: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }

            try {
                // Parse geofences JSON
                val type = object : com.google.gson.reflect.TypeToken<List<GeofenceAssignment>>() {}.type
                val geofences: List<GeofenceAssignment> = Gson().fromJson(geofencesJson, type)

                // Store minimal state for passive monitoring
                val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
                prefs.edit().apply {
                    putString(Constants.KEY_WORKER_ID, workerId)
                    putString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, geofencesJson)
                    putBoolean(Constants.KEY_IS_PASSIVE_MONITORING, true)
                    apply()
                }

                // Register geofences with GeofencingClient (no GPS tracking started)
                val geofencingClient = LocationServices.getGeofencingClient(context)
                val geofenceList = geofences.take(20).filter { it.status != "completed" }.map { assignment ->
                    com.google.android.gms.location.Geofence.Builder()
                        .setRequestId(assignment.id)
                        .setCircularRegion(assignment.latitude, assignment.longitude, assignment.radius)
                        .setExpirationDuration(com.google.android.gms.location.Geofence.NEVER_EXPIRE)
                        .setTransitionTypes(
                            com.google.android.gms.location.Geofence.GEOFENCE_TRANSITION_ENTER or
                            com.google.android.gms.location.Geofence.GEOFENCE_TRANSITION_EXIT
                        )
                        .build()
                }

                val geofencingRequest = com.google.android.gms.location.GeofencingRequest.Builder()
                    .setInitialTrigger(com.google.android.gms.location.GeofencingRequest.INITIAL_TRIGGER_ENTER)
                    .addGeofences(geofenceList)
                    .build()

                geofencingClient.addGeofences(geofencingRequest, getGeofencePendingIntent(context))
                    .addOnSuccessListener {
                        Log.d("BackgroundLocationModule", "✅ Passive geofence monitoring started: ${geofences.size} geofences")
                        promise.resolve(Unit)
                    }
                    .addOnFailureListener { e ->
                        promise.reject("GEOFENCE_ERROR", "Failed to start geofence monitoring: ${e.message}", e)
                    }

            } catch (e: Exception) {
                promise.reject("PARSE_ERROR", "Failed to parse geofences: ${e.message}", e)
            }
        }

        AsyncFunction("stopGeofenceMonitoring") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }

            val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            val isPassiveMonitoring = prefs.getBoolean(Constants.KEY_IS_PASSIVE_MONITORING, false)

            if (!isPassiveMonitoring) {
                promise.resolve(Unit)
                return@AsyncFunction
            }

            // Clear passive monitoring state
            prefs.edit().apply {
                remove(Constants.KEY_IS_PASSIVE_MONITORING)
                remove(Constants.KEY_WORKER_ID)
                remove(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS)
                apply()
            }

            // Remove geofences
            val geofencingClient = LocationServices.getGeofencingClient(context)
            geofencingClient.removeGeofences(getGeofencePendingIntent(context))
                .addOnCompleteListener {
                    Log.d("BackgroundLocationModule", "🛑 Passive geofence monitoring stopped")
                    promise.resolve(Unit)
                }
        }

        AsyncFunction("isGeofenceMonitoringActive") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }

            val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            val isActive = prefs.getBoolean(Constants.KEY_IS_PASSIVE_MONITORING, false)
            promise.resolve(isActive)
        }

        AsyncFunction("updateGeofences") { geofencesJson: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }

            val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            val isPassiveMonitoring = prefs.getBoolean(Constants.KEY_IS_PASSIVE_MONITORING, false)

            if (!isPassiveMonitoring) {
                promise.reject("NOT_ACTIVE", "Passive monitoring is not active. Call startGeofenceMonitoring first.", null)
                return@AsyncFunction
            }

            try {
                // Parse new geofences JSON
                val type = object : com.google.gson.reflect.TypeToken<List<GeofenceAssignment>>() {}.type
                val geofences: List<GeofenceAssignment> = Gson().fromJson(geofencesJson, type)

                // Update stored geofences
                prefs.edit().putString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, geofencesJson).apply()

                // Re-register geofences
                val geofencingClient = LocationServices.getGeofencingClient(context)
                
                // First remove old geofences
                geofencingClient.removeGeofences(getGeofencePendingIntent(context)).addOnCompleteListener {
                    // Then add new geofences
                    val geofenceList = geofences.take(20).filter { it.status != "completed" }.map { assignment ->
                        com.google.android.gms.location.Geofence.Builder()
                            .setRequestId(assignment.id)
                            .setCircularRegion(assignment.latitude, assignment.longitude, assignment.radius)
                            .setExpirationDuration(com.google.android.gms.location.Geofence.NEVER_EXPIRE)
                            .setTransitionTypes(
                                com.google.android.gms.location.Geofence.GEOFENCE_TRANSITION_ENTER or
                                com.google.android.gms.location.Geofence.GEOFENCE_TRANSITION_EXIT
                            )
                            .build()
                    }

                    val geofencingRequest = com.google.android.gms.location.GeofencingRequest.Builder()
                        .setInitialTrigger(com.google.android.gms.location.GeofencingRequest.INITIAL_TRIGGER_ENTER)
                        .addGeofences(geofenceList)
                        .build()

                    geofencingClient.addGeofences(geofencingRequest, getGeofencePendingIntent(context))
                        .addOnSuccessListener {
                            Log.d("BackgroundLocationModule", "🔄 Geofences updated: ${geofences.size} geofences")
                            promise.resolve(Unit)
                        }
                        .addOnFailureListener { e ->
                            promise.reject("GEOFENCE_ERROR", "Failed to update geofences: ${e.message}", e)
                        }
                }

            } catch (e: Exception) {
                promise.reject("PARSE_ERROR", "Failed to parse geofences: ${e.message}", e)
            }
        }
    }
}
