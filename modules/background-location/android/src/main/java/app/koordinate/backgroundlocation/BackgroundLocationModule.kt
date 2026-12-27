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

    override fun definition() = ModuleDefinition {
        Name("BackgroundLocation")

        // Fired when native code checks in automatically and when the server answers the upload.
        // Body: { sessionId, status: "checked_in" | "synced" | "already_checked_in" | "open_session_earlier" | "rejected"
        //   | "disabled_permissions" (sessionId "") | "session_ended"
        //   | "checked_out" | "checkout_synced" | "checkout_already_ended" | "checkout_rejected" }.
        Events("onAutoCheckIn")

        OnCreate {
            AutoCheckInEvents.listener = { sessionId, status ->
                sendEvent("onAutoCheckIn", android.os.Bundle().apply {
                    putString("sessionId", sessionId)
                    putString("status", status)
                })
            }
        }

        OnDestroy {
            AutoCheckInEvents.listener = null
        }

        AsyncFunction("start") { workerId: String, assignmentId: String, companyId: String, supabaseConfig: String, deviceToken: String, deviceSecret: String, geofenceAssignments: String, promise: Promise ->
            val reactContext = appContext.reactContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "React Application Context is null.", null)
                return@AsyncFunction
            }
            val context = reactContext.applicationContext

            val parsedSupabaseConfig = Gson().fromJson(supabaseConfig, SupabaseConfig::class.java)

            val hasFine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (!hasFine) {
                promise.reject("PERMISSION_DENIED", "ACCESS_FINE_LOCATION not granted.", null)
                return@AsyncFunction
            }
            // Only once tracking can actually start.
            DeviceAuthenticator(context).storeCredentials(deviceToken, deviceSecret)

            TrackingStarter.start(
                context,
                workerId = workerId,
                assignmentId = assignmentId,
                companyId = companyId,
                supabaseUrl = parsedSupabaseConfig.url,
                supabaseKey = parsedSupabaseConfig.key,
                geofenceAssignments = geofenceAssignments,
                sessionId = parsedSupabaseConfig.sessionId.orEmpty(),
                locationName = parsedSupabaseConfig.locationName
            )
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
                        // An arrival is being checked right now (the service runs without a session).
                        "autoCheckInInProgress" to AutoCheckInManager.inProgress.get(),
                        // The worker left the day's last site; waiting out the 5 minutes.
                        "autoCheckOutPending" to AutoCheckOutManager.isPending(context),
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
            
            // Stops the service, clears prefs and removes the geofences. Resolves only after the
            // geofences are gone so a rapid stop()  start() doesn't race with old ones, and after
            // auto check-in is armed again (if it's on), so the next arrival at a site is caught.
            TrackingStarter.stop(context) { promise.resolve(Unit) }
        }

        // Break: stop recording location but keep the session open. Resolves false if no
        // session is tracked.
        AsyncFunction("pause") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            promise.resolve(TrackingStarter.pause(context))
        }

        // End of a break: record location again for the same session.
        AsyncFunction("resume") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            try {
                promise.resolve(TrackingStarter.resume(context))
            } catch (e: Exception) {
                promise.reject("RESUME_ERROR", "Could not resume tracking: ${e.message}", e)
            }
        }

        AsyncFunction("isPaused") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.resolve(false)
                return@AsyncFunction
            }
            promise.resolve(TrackingStarter.isPaused(context))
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

        // Deletes local location data that already reached the server (see LocalDataPurger).
        AsyncFunction("purgeLocalData") { olderThanDays: Int, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            Thread {
                try {
                    promise.resolve(LocalDataPurger.purge(context, olderThanDays))
                } catch (e: Exception) {
                    promise.reject("PURGE_ERROR", "Failed to purge local data: ${e.message}", e)
                }
            }.start()
        }
        
        // Rows the server hasn't accepted or permanently rejected yet: location events, auto
        // check-ins and auto check-outs. Sign-out waits for 0 before signOutCleanup().
        AsyncFunction("getUnsentCount") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    promise.resolve(LocalDataPurger.unsentCount(context))
                } catch (e: Exception) {
                    promise.reject("UNSENT_COUNT_ERROR", "Failed to count unsent rows: ${e.message}", e)
                }
            }
        }

        // Sign-out: stops everything and deletes all local data of this module (see LocalDataPurger.signOutCleanup).
        AsyncFunction("signOutCleanup") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    LocalDataPurger.signOutCleanup(context)
                } catch (e: Exception) {
                    Log.w("BackgroundLocationModule", "signOutCleanup: ${e.message}")
                }
                promise.resolve(Unit)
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

        //  Automatic check-in 
        // The app sends the worker's upcoming sites and assignments plus everything native code
        // needs to check in on its own (company, Supabase config, device credentials).
        // See AutoCheckInManager for the flow.

        AsyncFunction("startGeofenceMonitoring") { configJson: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            try {
                val config = Gson().fromJson(configJson, AutoCheckInConfig::class.java)
                AutoCheckInManager.configure(context, config)
                promise.resolve(Unit)
            } catch (e: Exception) {
                promise.reject("AUTO_CHECKIN_CONFIG_ERROR", "Invalid auto check-in config: ${e.message}", e)
            }
        }

        AsyncFunction("stopGeofenceMonitoring") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            AutoCheckInManager.disable(context)
            promise.resolve(Unit)
        }

        AsyncFunction("isGeofenceMonitoringActive") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.resolve(false)
                return@AsyncFunction
            }
            promise.resolve(AutoCheckInStore.isEnabled(context))
        }

        // Set when native switched auto check-in off for a missing permission ("location" / "notifications").
        AsyncFunction("getAutoCheckInDisabledReason") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.resolve(null)
                return@AsyncFunction
            }
            promise.resolve(AutoCheckInStore.disabledReason(context))
        }

        // Only clears the reason; startGeofenceMonitoring() enables auto check-in again.
        AsyncFunction("clearAutoCheckInDisabledReason") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            AutoCheckInStore.clearDisabledReason(context)
            promise.resolve(Unit)
        }

        // Notification texts in the app's language (native code can't use i18next).
        AsyncFunction("setLocalizedStrings") { stringsJson: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            LocalizedStrings.save(context, stringsJson)
            promise.resolve(Unit)
        }

        // Auto check-ins whose current status the app hasn't acknowledged yet (see AUTO_CHECKIN.md).
        AsyncFunction("getAutoCheckIns") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    val rows = AutoCheckInDb(context).unseen().map { r ->
                        mapOf(
                            "id" to r.id,
                            "status" to r.status,
                            "workerId" to r.workerId,
                            "companyId" to r.companyId,
                            "assignmentId" to r.assignmentId,
                            "siteKey" to r.siteKey,
                            "localDate" to r.localDate,
                            "startTime" to r.startTime,
                            "assignedDate" to r.assignedDate,
                            "sortKey" to r.sortKey,
                            "refId" to r.refId,
                            "refType" to r.refType,
                            "ended" to r.ended
                        )
                    }
                    promise.resolve(rows)
                } catch (e: Exception) {
                    promise.reject("AUTO_CHECKIN_READ_ERROR", "Failed to read auto check-ins: ${e.message}", e)
                }
            }
        }

        // JSON array [{ id, status }]: the app has imported these rows with these statuses.
        AsyncFunction("ackAutoCheckIns") { json: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    val array = org.json.JSONArray(json)
                    val items = (0 until array.length()).map { i ->
                        val item = array.getJSONObject(i)
                        item.getString("id") to item.getInt("status")
                    }
                    AutoCheckInDb(context).ack(items)
                    promise.resolve(Unit)
                } catch (e: Exception) {
                    promise.reject("AUTO_CHECKIN_ACK_ERROR", "Failed to acknowledge auto check-ins: ${e.message}", e)
                }
            }
        }

        // Cancels a queued auto check-in (status 0  5). Resolves false if it was already uploaded.
        AsyncFunction("cancelAutoCheckIn") { id: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    promise.resolve(AutoCheckInManager.cancel(context, id))
                } catch (e: Exception) {
                    promise.reject("AUTO_CHECKIN_CANCEL_ERROR", "Failed to cancel auto check-in: ${e.message}", e)
                }
            }
        }

        //  Automatic check-out 
        // Native session tracking checks the worker out after they left the day's last site for
        // 5 minutes. See AutoCheckOutManager and AUTO_CHECKIN.md, "Automatic check-out".

        // { enabled: true, workerId, supabaseUrl, supabaseKey, deviceToken, deviceSecret, lastSites } or { enabled: false }.
        AsyncFunction("setAutoCheckOutConfig") { configJson: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            try {
                val config = Gson().fromJson(configJson, AutoCheckOutConfig::class.java)
                    ?: throw IllegalArgumentException("empty config")
                AutoCheckOutManager.configure(context, config)
                promise.resolve(Unit)
            } catch (e: Exception) {
                promise.reject("AUTO_CHECKOUT_CONFIG_ERROR", "Invalid auto check-out config: ${e.message}", e)
            }
        }

        // Automatic check-outs whose current status the app hasn't acknowledged yet.
        AsyncFunction("getAutoCheckOuts") { promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    val rows = AutoCheckOutDb(context).unseen().map { r ->
                        mapOf(
                            "sessionId" to r.sessionId,
                            "status" to r.status,
                            "workerId" to r.workerId,
                            "assignmentId" to r.assignmentId,
                            "endTime" to r.endTime
                        )
                    }
                    promise.resolve(rows)
                } catch (e: Exception) {
                    promise.reject("AUTO_CHECKOUT_READ_ERROR", "Failed to read auto check-outs: ${e.message}", e)
                }
            }
        }

        // JSON array [{ sessionId, status }]: the app has imported these rows with these statuses.
        AsyncFunction("ackAutoCheckOuts") { json: String, promise: Promise ->
            val context = appContext.reactContext?.applicationContext ?: run {
                promise.reject("APP_CONTEXT_ERROR", "Context is null.", null)
                return@AsyncFunction
            }
            moduleScope.launch {
                try {
                    val array = org.json.JSONArray(json)
                    val items = (0 until array.length()).map { i ->
                        val item = array.getJSONObject(i)
                        item.getString("sessionId") to item.getInt("status")
                    }
                    AutoCheckOutDb(context).ack(items)
                    promise.resolve(Unit)
                } catch (e: Exception) {
                    promise.reject("AUTO_CHECKOUT_ACK_ERROR", "Failed to acknowledge auto check-outs: ${e.message}", e)
                }
            }
        }
    }
}