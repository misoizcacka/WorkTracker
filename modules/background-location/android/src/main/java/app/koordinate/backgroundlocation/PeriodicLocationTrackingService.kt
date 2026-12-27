package app.koordinate.backgroundlocation

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.*
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.util.UUID

/**
 * Tracking modes for the location service.
 * 
 * PASSIVE: Worker confirmed inside geofence - balanced power, 5-min updates
 * EXIT_PENDING: Possible exit detected - HIGH ACCURACY, 30-sec updates to confirm with GPS
 * ACTIVE: Worker confirmed outside geofence - high accuracy, 1-min updates
 */
enum class TrackingMode {
    PASSIVE,        // Inside geofence - balanced power, slow updates
    EXIT_PENDING,   // Verifying exit - HIGH ACCURACY, fast updates
    ACTIVE          // Outside geofence - high accuracy, regular updates
}

class PeriodicLocationTrackingService : Service() {

    companion object {
        /**
         * In-process liveness flag. Set true in onCreate, false in onDestroy.
         * WorkManager reads this instead of the deprecated getRunningServices().
         * AtomicBoolean is used for safe cross-thread reads (WorkManager runs on
         * a background thread in the same process).
         */
        val isRunning = java.util.concurrent.atomic.AtomicBoolean(false)
    }

    private lateinit var fusedLocationClient: FusedLocationProviderClient
    private lateinit var geofencingClient: GeofencingClient
    private lateinit var locationCallback: LocationCallback
    // Single SupabaseService instance - created once in onCreate so we reuse the
    // OkHttpClient connection pool and avoid spawning new threads on every callback.
    private var supabaseService: SupabaseService? = null
    // null = no location request is active yet. Starting at PASSIVE made the first
    // switchToMode(PASSIVE) a no-op, so on-site check-ins never started location updates.
    private var currentMode: TrackingMode? = null

    // EXIT_PENDING time limit (see Constants.EXIT_PENDING_TIMEOUT_MS).
    private val mainHandler = android.os.Handler(Looper.getMainLooper())
    private val exitPendingTimeout = Runnable {
        if (currentMode == TrackingMode.EXIT_PENDING) {
            Log.w("PeriodicLocationTrackingService", "EXIT_PENDING timed out without a GPS decision - back to PASSIVE")
            LocationFileLogger.w(this, "Geofence", "EXIT_PENDING timed out after ${Constants.EXIT_PENDING_TIMEOUT_MS / 60000} min without GPS confirmation - back to PASSIVE (force-checks continue)")
            // Back to "inside": otherwise the next force-check sees "outside" and cancels itself.
            getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE).edit()
                .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)
                .putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, true)
                .apply()
            switchToMode(TrackingMode.PASSIVE)
        }
    }
    private val serviceJob = SupervisorJob()
    private val serviceScope = CoroutineScope(
        Dispatchers.IO + serviceJob + CoroutineExceptionHandler { _, throwable ->
            Log.e("PeriodicLocationTrackingService", "Uncaught coroutine exception: ${throwable.message}", throwable)
        }
    )
    private var activeAssignments: List<GeofenceAssignment> = emptyList()
    private var lastLocationSentTime: Long = 0L
    // Auto check-ins being verified in this service (ACTION_AUTO_CHECKIN).
    private val autoCheckInsRunning = java.util.concurrent.atomic.AtomicInteger(0)
    // An automatic check-out exit candidate is open: ACTIVE mode then uses no distance filter.
    private var autoCheckOutPending = false
    // Set in onDestroy (main thread); posted work checks it.
    private var destroyed = false

    private val geofencePendingIntent: PendingIntent by lazy {
        val intent = Intent(this, GeofenceBroadcastReceiver::class.java)
        // Ensure the intent is explicit to the receiver class
        intent.setPackage(packageName)
        
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        PendingIntent.getBroadcast(this, Constants.GEOFENCE_PENDING_INTENT_REQUEST_CODE, intent, flags)
    }

    override fun onCreate() {
        super.onCreate()
        isRunning.set(true)
        createNotificationChannel()
        
        // Use applicationContext for clients to avoid service-context permission quirks
        fusedLocationClient = LocationServices.getFusedLocationProviderClient(applicationContext)
        geofencingClient = LocationServices.getGeofencingClient(applicationContext)
        
        // Log battery optimization status - if optimized, geofences often fail
        val powerManager = getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
        val isIgnoringBatteryOptimizations = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            powerManager.isIgnoringBatteryOptimizations(packageName)
        } else true
        Log.d("PeriodicLocationTrackingService", "Battery Optimization Ignored: $isIgnoringBatteryOptimizations (Geofencing works best when TRUE)")

        loadAssignmentsFromPrefs()
        // Survives a service restart, so a restarted ACTIVE request keeps fixes coming.
        autoCheckOutPending = AutoCheckOutManager.isPending(applicationContext)

        // Build the single shared SupabaseService now that prefs are available.
        // If credentials are not stored yet (first cold start before JS calls start()),
        // supabaseService stays null and handleLocationResult will skip sending - safe.
        val sharedPrefs = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val supabaseUrl = sharedPrefs.getString(Constants.KEY_SUPABASE_URL, null)
        val supabaseKey = sharedPrefs.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)
        if (supabaseUrl != null && supabaseKey != null) {
            supabaseService = SupabaseService(applicationContext, supabaseUrl, supabaseKey, DeviceAuthenticator(applicationContext))
        }

        locationCallback = object : LocationCallback() {
            override fun onLocationResult(locationResult: LocationResult) {
                try {
                    handleLocationResult(locationResult)
                } catch (e: Exception) {
                    Log.e("PeriodicLocationTrackingService", "Unhandled exception in locationCallback: ${e.message}", e)
                }
            }
        }
    }

    private fun handleLocationResult(locationResult: LocationResult) {
        // Tells the alarm fallback and the force-check that fused fixes are arriving: the arrival
        // time of every fix, before any throttle or early return below.
        getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putLong(Constants.KEY_LAST_FUSED_EVENT_TIME, System.currentTimeMillis())
            .apply()

        // Automatic check-out: every fix, before anything below can return early or throttle.
        evaluateAutoCheckOut(locationResult)

        val location = locationResult.lastLocation ?: return
        val currentTime = System.currentTimeMillis()

        if (activeAssignments.isEmpty()) {
            loadAssignmentsFromPrefs()
        }

        val sharedPrefs = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val workerId = sharedPrefs.getString(Constants.KEY_WORKER_ID, null)
        val companyId = sharedPrefs.getString(Constants.KEY_COMPANY_ID, null)
        val supabaseUrl = sharedPrefs.getString(Constants.KEY_SUPABASE_URL, null)
        val supabaseKey = sharedPrefs.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)
        val currentAssignmentId = sharedPrefs.getString(Constants.KEY_ASSIGNMENT_ID, null)

        // Lazily build supabaseService if it wasn't available at onCreate time
        // (credentials arrive via start() which runs after the service is created on boot).
        if (supabaseService == null && supabaseUrl != null && supabaseKey != null) {
            supabaseService = SupabaseService(applicationContext, supabaseUrl, supabaseKey, DeviceAuthenticator(applicationContext))
        }
        val svc = supabaseService ?: return  // no credentials yet - nothing to send

        // 1. PRIORITIZE GEOFENCE CHECK (with hybrid GPS+WiFi quality detection + EXIT_PENDING state)
        // Get location quality for hybrid geofence detection
        val quality = Constants.getLocationQuality(location)
        
        val isExitPending = sharedPrefs.getBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)
        
        var transitionDetected = false
        var modeChangeNeeded = false
        var newMode: TrackingMode? = null

        // Inside one of today's OTHER session sites (not the current assignment), judged from this
        // fix with the same quality rule as an entry. The worker counts as inside if inside ANY of
        // the session's geofences, so another site of the day doesn't force ACTIVE GPS.
        val insideOtherSite = quality != null && activeAssignments.any { a ->
            if (a.id == currentAssignmentId) return@any false
            val d = location.distanceTo(Location("target").apply { latitude = a.latitude; longitude = a.longitude })
            val isGPS = quality.source == LocationSource.GPS_HIGH_QUALITY || quality.source == LocationSource.GPS_MEDIUM_QUALITY
            val isGoodWiFi = quality.trustScore >= 60 && location.accuracy < a.radius * 0.4f
            d <= a.radius && (isGPS || isGoodWiFi)
        }
        
        activeAssignments.forEach {
            val target = Location("target").apply { latitude = it.latitude; longitude = it.longitude }
            val dist = location.distanceTo(target)
            val isNowInside = dist <= it.radius
            val status = if (isNowInside) "INSIDE" else "OUTSIDE"
            Log.d("PeriodicLocationTrackingService", "Fence ${it.id.take(8)}: Dist ${dist.toInt()}m -> $status")

            val manualKey = "manual_inside_${it.id}"
            val hasPreviousState = sharedPrefs.contains(manualKey)
            val wasInside = sharedPrefs.getBoolean(manualKey, !isNowInside)

            // Skip if this isn't the current assignment
            if (it.id != currentAssignmentId) {
                return@forEach
            }

            // Handle transitions
            if (isNowInside != wasInside || !hasPreviousState) {
                val isRealTransition = hasPreviousState
                val isInitialEntry = !hasPreviousState && isNowInside
                val isPhantomExit = !hasPreviousState && !isNowInside
                
                // Don't trigger exits for geofences we were never in
                if (isPhantomExit) {
                    sharedPrefs.edit().putBoolean(manualKey, isNowInside).apply()
                    return@forEach
                }
                
                if (!isRealTransition && !isInitialEntry) {
                    sharedPrefs.edit().putBoolean(manualKey, isNowInside).apply()
                    return@forEach
                }
                
                val eventType = if (isNowInside) "enter_geofence" else "exit_geofence"
                
                // IMPROVED GEOFENCE POLICY WITH EXIT_PENDING STATE:
                if (isNowInside) {
                    // ============ ENTER LOGIC ============
                    // Accept GPS OR high-quality WiFi (trust >= 60, well inside geofence)
                    val canEnter = if (quality == null) {
                        false
                    } else {
                        val isGPS = quality.source == LocationSource.GPS_HIGH_QUALITY || 
                                    quality.source == LocationSource.GPS_MEDIUM_QUALITY
                        val isGoodWiFi = quality.trustScore >= 60 && location.accuracy < it.radius * 0.4f
                        isGPS || isGoodWiFi
                    }
                    
                    if (canEnter) {
                        // CONFIRMED ENTER - switch to PASSIVE immediately
                        Log.d("PeriodicLocationTrackingService", "CONFIRMED ENTER for ${it.id.take(8)} (source: ${quality?.source?.label})")
                        sharedPrefs.edit()
                            .putBoolean(manualKey, true)
                            .putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, true)
                            .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)
                            .apply()
                        transitionDetected = true
                        modeChangeNeeded = true
                        newMode = TrackingMode.PASSIVE
                        
                        if (workerId != null && companyId != null) {
                            serviceScope.launch {
                                BackgroundLocationManager.sendGeofenceTransitionEvent(
                                    applicationContext, it.id, eventType, workerId, companyId, location.latitude, location.longitude, svc, Constants.eventTimeFor(location), Constants.isMockLocation(location)
                                )
                                LocationFileLogger.i(
                                    this@PeriodicLocationTrackingService,
                                    "Geofence",
                                    "ENTER geofence ${it.id.take(8)} " +
                                    "(dist: ${dist.toInt()}m, source: ${quality?.source?.label}, trust: ${quality?.trustScore}%)"
                                )
                            }
                        }
                    } else {
                        // Entry quality insufficient - log and skip
                        val reason = if (quality == null) {
                            "location quality too poor"
                        } else {
                            "WiFi quality insufficient for entry (trust: ${quality.trustScore}%, accuracy: ${location.accuracy.toInt()}m)"
                        }
                        LocationFileLogger.w(
                            this@PeriodicLocationTrackingService,
                            "Geofence",
                            "Geofence entry blocked: $reason"
                        )
                        Log.w("PeriodicLocationTrackingService", "Skipping geofence entry: $reason")
                    }
                } else {
                    // ============ EXIT LOGIC WITH EXIT_PENDING STATE ============
                    
                    // Check if we have GPS quality to CONFIRM exit
                    val hasGPSQuality = quality != null && (
                        quality.source == LocationSource.GPS_HIGH_QUALITY || 
                        quality.source == LocationSource.GPS_MEDIUM_QUALITY
                    )
                    
                    if (hasGPSQuality) {
                        // CONFIRMED EXIT WITH GPS - switch to ACTIVE immediately, or stay PASSIVE if
                        // the worker is at another of today's sites.
                        Log.d("PeriodicLocationTrackingService", "CONFIRMED EXIT for ${it.id.take(8)} with GPS (source: ${quality.source.label}, at another site: $insideOtherSite)")
                        sharedPrefs.edit()
                            .putBoolean(manualKey, false)
                            .putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, insideOtherSite)
                            .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)
                            .apply()
                        transitionDetected = true
                        modeChangeNeeded = true
                        newMode = if (insideOtherSite) TrackingMode.PASSIVE else TrackingMode.ACTIVE
                        
                        if (workerId != null && companyId != null) {
                            serviceScope.launch {
                                BackgroundLocationManager.sendGeofenceTransitionEvent(
                                    applicationContext, it.id, eventType, workerId, companyId, location.latitude, location.longitude, svc, Constants.eventTimeFor(location), Constants.isMockLocation(location)
                                )
                                LocationFileLogger.i(
                                    this@PeriodicLocationTrackingService,
                                    "Geofence",
                                    "EXIT geofence ${it.id.take(8)} " +
                                    "(dist: ${dist.toInt()}m, source: ${quality.source.label}, trust: ${quality.trustScore}%)"
                                )
                            }
                        }
                    } else if (insideOtherSite) {
                        // Left the current site's fence but inside another of today's sites:
                        // no exit verification needed, stay on balanced power.
                        Log.d("PeriodicLocationTrackingService", "Outside ${it.id.take(8)} but inside another site of the day - no EXIT_PENDING")
                        if (isExitPending) {
                            sharedPrefs.edit().putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false).apply()
                        }
                        sharedPrefs.edit().putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, true).apply()
                        if (currentMode != TrackingMode.PASSIVE) {
                            modeChangeNeeded = true
                            newMode = TrackingMode.PASSIVE
                        }
                    } else if (!isExitPending) {
                        // POSSIBLE EXIT DETECTED - switch to EXIT_PENDING to verify with GPS
                        // This happens when WiFi/network says we might be outside
                        Log.d("PeriodicLocationTrackingService", "POSSIBLE EXIT detected for ${it.id.take(8)} - switching to EXIT_PENDING mode to verify with GPS")
                        LocationFileLogger.w(
                            this@PeriodicLocationTrackingService,
                            "Geofence",
                            "Possible exit detected (got: ${quality?.source?.label ?: "no signal"}, trust: ${quality?.trustScore ?: 0}%, dist: ${dist.toInt()}m) - activating high-accuracy GPS to verify"
                        )
                        sharedPrefs.edit()
                            .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, true)
                            .apply()
                        modeChangeNeeded = true
                        newMode = TrackingMode.EXIT_PENDING
                    } else {
                        // Already in EXIT_PENDING mode, still no GPS confirmation
                        Log.d("PeriodicLocationTrackingService", "EXIT_PENDING: Still waiting for GPS confirmation (got: ${quality?.source?.label ?: "no signal"})")
                        LocationFileLogger.w(
                            this@PeriodicLocationTrackingService,
                            "Geofence",
                            "EXIT_PENDING: Waiting for GPS (got: ${quality?.source?.label ?: "no signal"}, trust: ${quality?.trustScore ?: 0}%, dist: ${dist.toInt()}m)"
                        )
                    }
                }
            } else if (isExitPending && isNowInside) {
                // Only accept HIGH-QUALITY GPS to cancel EXIT_PENDING
                val hasHighQualityGPS = quality != null && (
                    quality.source == LocationSource.GPS_HIGH_QUALITY || 
                    quality.source == LocationSource.GPS_MEDIUM_QUALITY
                ) && quality.trustScore >= 75
                
                if (hasHighQualityGPS) {
                    // FALSE ALARM - HIGH-QUALITY GPS confirms we're still inside
                    Log.d("PeriodicLocationTrackingService", "FALSE ALARM: GPS confirms still inside ${it.id.take(8)} - switching back to PASSIVE")
                    LocationFileLogger.i(
                        this@PeriodicLocationTrackingService,
                        "Geofence",
                        "Exit false alarm - GPS confirms still inside (dist: ${dist.toInt()}m, source: ${quality.source.label}, trust: ${quality.trustScore}%)"
                    )
                    sharedPrefs.edit()
                        .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)
                        // A force-check may have marked us outside; we're confirmed inside again.
                        // Without this the next force-check saw "outside" and stopped scheduling itself.
                        .putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, true)
                        .apply()
                    modeChangeNeeded = true
                    newMode = TrackingMode.PASSIVE
                } else {
                    // Low quality signal says "inside" but not trustworthy - keep waiting for GPS
                    Log.d("PeriodicLocationTrackingService", "EXIT_PENDING: Low quality signal suggests inside, but waiting for GPS confirmation")
                    LocationFileLogger.w(
                        this@PeriodicLocationTrackingService,
                        "Geofence",
                        "EXIT_PENDING: Ignoring low-quality signal (source: ${quality?.source?.label}, trust: ${quality?.trustScore}%) - waiting for GPS"
                    )
                }
            } else if (isExitPending && !isNowInside) {
                // Exit verification (force-check or a geofence signal) while this site's state is
                // already "outside": a good GPS fix decides between another site of the day and outside.
                val hasHighQualityGPS = quality != null && (
                    quality.source == LocationSource.GPS_HIGH_QUALITY ||
                    quality.source == LocationSource.GPS_MEDIUM_QUALITY
                ) && quality.trustScore >= 75
                if (hasHighQualityGPS) {
                    Log.d("PeriodicLocationTrackingService", "EXIT_PENDING resolved by GPS: inside another site = $insideOtherSite")
                    sharedPrefs.edit()
                        .putBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false)
                        .putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, insideOtherSite)
                        .apply()
                    modeChangeNeeded = true
                    newMode = if (insideOtherSite) TrackingMode.PASSIVE else TrackingMode.ACTIVE
                }
            }

            // Keep the mode in line with the confirmed state. That state now survives restarts, so a
            // restart can begin in a mode that doesn't match it (e.g. ACTIVE because the first fix was
            // poor, while the worker is confirmed inside). Only when nothing changed above.
            // Inside = inside the current site or any other site of the day.
            if (!modeChangeNeeded && !isExitPending && hasPreviousState && isNowInside == wasInside) {
                val insideAny = wasInside || insideOtherSite
                val expectedMode = if (insideAny) TrackingMode.PASSIVE else TrackingMode.ACTIVE
                if (currentMode != expectedMode) {
                    Log.d("PeriodicLocationTrackingService", "Mode $currentMode doesn't match confirmed state (inside any site=$insideAny) - switching to $expectedMode")
                    // Force-checks only run while this says inside.
                    sharedPrefs.edit().putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, insideAny).apply()
                    modeChangeNeeded = true
                    newMode = expectedMode
                }
            }
        }

        // Apply mode change if needed
        if (modeChangeNeeded && newMode != null) {
            Log.d("PeriodicLocationTrackingService", "Mode change requested: $currentMode -> $newMode")
            switchToMode(newMode)
        }

        if (transitionDetected) {
            lastLocationSentTime = currentTime
        }

        // 2. PERIODIC TRACKING LOGIC
        // While verifying a possible exit, the 30-second GPS fixes only feed the transition logic above.
        // They are not stored as events: they add no value to hours or reports, only rows and uploads.
        if (currentMode == TrackingMode.EXIT_PENDING) {
            return
        }

        // PASSIVE requests fixes every 5 min (setMinUpdateIntervalMillis), so a shorter indoor
        // throttle here could never take effect.
        val interval = when (currentMode ?: TrackingMode.PASSIVE) {
            TrackingMode.ACTIVE -> Constants.ACTIVE_TRACKING_INTERVAL_MS  // 1 min
            TrackingMode.EXIT_PENDING -> Constants.EXIT_PENDING_INTERVAL_MS  // 30 sec
            TrackingMode.PASSIVE -> Constants.PASSIVE_TRACKING_INTERVAL_MS  // 5 min
        }
        
        if (currentTime - lastLocationSentTime < interval - 5000L) {
            Log.d("PeriodicLocationTrackingService", "Skipping periodic update - event recently sent. Mode: ${currentMode ?: TrackingMode.PASSIVE}")
            return
        }

        // HYBRID LOCATION QUALITY: Use the quality already calculated above
        if (quality == null) {
            LocationFileLogger.w(
                this,
                "LocationUpdate",
                "Location quality too poor (accuracy: ${location.accuracy.toInt()}m), rejecting."
            )
            Log.w("PeriodicLocationTrackingService", "Rejecting location with insufficient quality")
            return
        }
        
        // For periodic updates: accept GPS (any) + WiFi with trust >= 40
        if (quality.trustScore < 40) {
            LocationFileLogger.w(
                this,
                "LocationUpdate",
                "Location trust score too low (${quality.trustScore}%, source: ${quality.source.label}), rejecting."
            )
            Log.w("PeriodicLocationTrackingService", "Rejecting location with trust score ${quality.trustScore}")
            return
        }

        Log.d("PeriodicLocationTrackingService", "--- PERIODIC LOCATION UPDATE ---")
        if (workerId != null && companyId != null && currentAssignmentId != null) {
            lastLocationSentTime = currentTime
            serviceScope.launch {
                val eventId = UUID.randomUUID().toString()
                val timestamp = Constants.eventTimeFor(location)
                val type = when (currentMode ?: TrackingMode.PASSIVE) {
                    TrackingMode.ACTIVE -> "active_tracking"
                    TrackingMode.EXIT_PENDING -> "active_tracking" // unreachable: EXIT_PENDING returns above
                    TrackingMode.PASSIVE -> "passive_tracking"
                }
                
                // Prepare notes with quality metadata
                val notes = buildString {
                    append("Periodic update ($type)")
                    if (Constants.isMockLocation(location)) append(" | ${Constants.MOCK_LOCATION_TAG}")
                    append(" | Source: ${quality.source.label}")
                    append(" | Trust: ${quality.trustScore}%")
                    append(" | Confidence: ${quality.confidence}")
                    if (quality.payrollVerified) append(" | Payroll verified")
                }
                
                svc.sendLocationEvent(
                    id = eventId,
                    timestamp = timestamp,
                    type = type,
                    assignmentId = currentAssignmentId,
                    workerId = workerId,
                    companyId = companyId,
                    latitude = location.latitude,
                    longitude = location.longitude,
                    notes = notes
                )
                
                // Log to file for diagnostics. No coordinates: accuracy and source only.
                LocationFileLogger.i(
                    this@PeriodicLocationTrackingService,
                    "LocationUpdate",
                    "Periodic update ($type): " +
                    "accuracy: ${String.format(java.util.Locale.US, "%.1f", location.accuracy)}m, source: ${quality.source.label}, trust: ${quality.trustScore}%"
                )
            }
        }
    }

    /**
     * Feeds every fix of this result to automatic check-out. While an exit candidate is open the
     * ACTIVE request drops its 20 m distance filter, so fixes keep coming when the worker stands
     * still just outside the site (otherwise the 5 minutes / 3 fixes could never be reached).
     */
    private fun evaluateAutoCheckOut(locationResult: LocationResult) {
        try {
            for (fix in locationResult.locations) {
                AutoCheckOutManager.onLocation(applicationContext, fix)
            }
            val pending = AutoCheckOutManager.isPending(applicationContext)
            if (pending != autoCheckOutPending) {
                autoCheckOutPending = pending
                if (currentMode == TrackingMode.ACTIVE) switchToMode(TrackingMode.ACTIVE, force = true)
            }
        } catch (e: Exception) {
            Log.e("PeriodicLocationTrackingService", "Auto check-out evaluation failed: ${e.message}", e)
        }
    }

    private fun loadAssignmentsFromPrefs() {
        try {
            val sharedPrefs = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            val json = sharedPrefs.getString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, null)
            if (json != null) {
                val type = object : TypeToken<List<GeofenceAssignment>>() {}.type
                val assignments: List<GeofenceAssignment> = Gson().fromJson(json, type)
                activeAssignments = assignments.filter { it.status != "completed" }
                Log.d("PeriodicLocationTrackingService", "Loaded ${activeAssignments.size} fences.")
            }
        } catch (e: Exception) {
            Log.e("PeriodicLocationTrackingService", "Load Error: ${e.message}")
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val isTracking = TrackingStarter.isTrackingSession(this)
        if (intent?.action == Constants.ACTION_AUTO_CHECKIN && !isTracking) {
            return startAutoCheckIn(intent)
        }

        val appPackageName = applicationContext.packageName
        if (!showForegroundNotification(appPackageName)) {
            // Can't run as a foreground service (e.g. location permission revoked). Stop instead of
            // crashing, and don't ask Android to restart us in a loop.
            stopSelf()
            return START_NOT_STICKY
        }

        if (TrackingStarter.isPaused(this)) {
            // On a break: whatever started us (sticky restart, boot, alarm, geofence), record nothing.
            Log.d("PeriodicLocationTrackingService", "Session is on a break - stopping.")
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val action = intent?.action
        if (action == Constants.ACTION_AUTO_CHECKIN) {
            // A session is already tracked: nothing to check.
            return START_STICKY
        }
        if (intent == null && !isTracking && autoCheckInsRunning.get() == 0) {
            // Sticky restart without a session (e.g. after an auto check-in that didn't happen).
            Log.d("PeriodicLocationTrackingService", "Restarted without a tracked session - stopping.")
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        if (action == Constants.ACTION_START_ACTIVE_TRACKING) {
            startLocationUpdates(true)
            return START_STICKY
        } else if (action == Constants.ACTION_STOP_ACTIVE_TRACKING) {
            startLocationUpdates(false)
            return START_STICKY
        } else if (action == "EXIT_PENDING") {
            // Triggered by GeofenceBroadcastReceiver when low-quality exit signal detected
            // Switch to EXIT_PENDING mode (HIGH_ACCURACY, 30-sec intervals) to verify with GPS
            Log.d("PeriodicLocationTrackingService", "EXIT_PENDING action received - switching to verification mode")
            switchToMode(TrackingMode.EXIT_PENDING)
            return START_STICKY
        } else if (action == "FORCE_CHECK_EXIT_DETECTED") {
            // Triggered by ForceCheckAlarmReceiver when alarm-based force-check detects exit during Doze
            Log.d("PeriodicLocationTrackingService", "FORCE_CHECK_EXIT_DETECTED action received - switching to EXIT_PENDING mode")
            LocationFileLogger.w(this, "Service", "Force-check alarm detected exit - switching to EXIT_PENDING")
            switchToMode(TrackingMode.EXIT_PENDING)
            return START_STICKY
        }

        val geofenceJson = intent?.getStringExtra("geofence_data")
        if (geofenceJson != null) {
            // Credentials were just written to SharedPreferences by BackgroundLocationModule.start()
            // - rebuild the SupabaseService so it picks up any updated url/key.
            val sp = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            val url = sp.getString(Constants.KEY_SUPABASE_URL, null)
            val key = sp.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)
            if (url != null && key != null) {
                supabaseService = SupabaseService(applicationContext, url, key, DeviceAuthenticator(applicationContext))
            }
            registerGeofences(geofenceJson)
        } else if (currentMode != null) {
            // Already running with location updates: a plain start (e.g. the restart alarm from
            // onTaskRemoved while we survived) must not re-run mode selection.
            Log.d("PeriodicLocationTrackingService", "Start without action while running in $currentMode - ignored.")
        } else {
            // Default to false (outside) so the service starts in ACTIVE mode on restart.
            // This is the safe default: if we don't know, assume the worker needs tracking.
            val isInside = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, false)
            startInitialMode(!isInside)
        }

        return START_STICKY
    }

    /**
     * DWELL on an auto check-in geofence while no session is tracked. Shows a "verifying"
     * notification in the foreground and runs the check. If it starts a session, TrackingStarter
     * sends geofence_data to this running service and it becomes the session tracker. Otherwise
     * the service stops again.
     */
    private fun startAutoCheckIn(intent: Intent): Int {
        val ids = intent.getStringArrayExtra(Constants.EXTRA_AUTO_CHECKIN_IDS)?.toList().orEmpty()
        val triggering: Location? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Constants.EXTRA_AUTO_CHECKIN_LOCATION, Location::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(Constants.EXTRA_AUTO_CHECKIN_LOCATION)
        }
        val siteName = ids.firstOrNull()?.let { AutoCheckInManager.siteNameForGeofenceId(this, it) }
        val shown = showForegroundNotification(
            applicationContext.packageName,
            titleOverride = LocalizedStrings.get(this, "autoCheckInVerifying", siteName),
            textOverride = LocalizedStrings.get(this, "trackingActive")
        )
        if (!shown || ids.isEmpty()) {
            stopIfIdle()
            return START_NOT_STICKY
        }

        autoCheckInsRunning.incrementAndGet()
        serviceScope.launch {
            try {
                AutoCheckInManager.handleDwell(applicationContext, ids, triggering)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.e("PeriodicLocationTrackingService", "Auto check-in failed: ${e.message}", e)
                LocationFileLogger.e(this@PeriodicLocationTrackingService, "AutoCheckIn", "Auto check-in failed: ${e.message}")
            } finally {
                autoCheckInsRunning.decrementAndGet()
                // Cancelled means the service is being destroyed already.
                if (isActive) mainHandler.post { stopIfIdle() }
            }
        }
        return START_NOT_STICKY
    }

    /**
     * Called when an auto check-in ends (and if the "verifying" notification couldn't be shown).
     * Stops the service if no session is tracked and no other check is running.
     */
    private fun stopIfIdle() {
        if (autoCheckInsRunning.get() > 0) return
        if (TrackingStarter.isTrackingSession(this)) {
            // TrackingStarter.start() normally delivered geofence_data to this service already. If
            // Android refused that start, take over the session here so it isn't left untracked.
            val json = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
                .getString(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS, null)
            if (lastGeofenceRegistrationTime == 0L && json != null) {
                LocationFileLogger.w(this, "AutoCheckIn", "Tracking start was not delivered - starting it in the service")
                showForegroundNotification(applicationContext.packageName)
                val sp = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
                val url = sp.getString(Constants.KEY_SUPABASE_URL, null)
                val key = sp.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)
                if (url != null && key != null) {
                    supabaseService = SupabaseService(applicationContext, url, key, DeviceAuthenticator(applicationContext))
                }
                registerGeofences(json)
            }
            return
        }
        Log.d("PeriodicLocationTrackingService", "No session tracked - stopping the service.")
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private fun registerGeofences(json: String) {
        // Debounce: ignore if we registered less than 3 seconds ago to prevent double-registration races
        val now = System.currentTimeMillis()
        if (now - lastGeofenceRegistrationTime < 3000L) {
            Log.d("PeriodicLocationTrackingService", "registerGeofences debounced - called too soon after last registration.")
            return
        }
        lastGeofenceRegistrationTime = now

        loadAssignmentsFromPrefs()
        
        // Clear in-memory dedup cache so a fresh check-in always fires new events
        BackgroundLocationManager.clearCache()

        // Start WorkManager fallback pings - ensures events are sent even when FusedLocation throttles delivery
        BackgroundLocationManager.startPeriodicUpdates(this)
        
        // Start AlarmManager fallback - guaranteed location updates every 6 min even in Doze mode
        LocationAlarmScheduler.scheduleNextAlarm(this)
        Log.d("PeriodicLocationTrackingService", "AlarmManager fallback started (6-min intervals)")
        
        LocationFileLogger.i(this, "Service", "Location tracking started: ${activeAssignments.size} geofences registered")

        // Keep the inside/outside state of today's assignments across re-registration (reboot,
        // watchdog restart, app relaunch). Wiping it turned a real exit after a restart into a
        // "phantom exit" that was never recorded. Only drop state for assignments no longer listed;
        // a new session clears all of it in BackgroundLocationModule.start().
        val sharedPrefs = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val editor = sharedPrefs.edit()
        val activeIds = activeAssignments.map { it.id }.toSet()
        sharedPrefs.all.keys
            .filter { it.startsWith("manual_inside_") && it.removePrefix("manual_inside_") !in activeIds }
            .forEach { editor.remove(it) }
        editor.apply()

        // Android allows 100 geofences per app.
        if (activeAssignments.size > Constants.MAX_SESSION_GEOFENCES) {
            LocationFileLogger.w(this, "Service", "${activeAssignments.size} sites today, registering the first ${Constants.MAX_SESSION_GEOFENCES} as geofences")
        }
        val geofences = activeAssignments.take(Constants.MAX_SESSION_GEOFENCES).map {
            Geofence.Builder()
                .setRequestId(it.id)
                .setCircularRegion(it.latitude, it.longitude, it.radius)
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
                .setNotificationResponsiveness(30 * 1000) // 30 seconds - balance between speed and battery (Android docs recommend >=5min for battery, but we need faster exits)
                .build()
        }

        if (geofences.isEmpty()) {
            // No site with a location: no geofence will ever switch the mode, so track as outside.
            Log.d("PeriodicLocationTrackingService", "No geofences for this session - starting ACTIVE updates.")
            startInitialMode(true)
        }

        if (geofences.isNotEmpty()) {
            val request = GeofencingRequest.Builder()
                .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER)
                .addGeofences(geofences)
                .build()

            try {
                geofencingClient.removeGeofences(geofencePendingIntent).addOnCompleteListener {
                    addSessionGeofences(request, retryAfterFailure = true)
                }
            } catch (e: SecurityException) {
                Log.e("PeriodicLocationTrackingService", "Security error during geofence reg: ${e.message}")
            }

            // OPTION 4: Use last known location for instant startup (never block the React Native bridge)
            // This provides instant app responsiveness - fresh location will arrive within seconds anyway
            // Using getLastLocation() instead of getCurrentLocation() prevents 10-15 second hangs when:
            // - App reopens after force-swipe in a building/tunnel (poor GPS)
            // - Device is in Doze mode
            // - Multiple location requests queue up during initialization
            // Tradeoff: Initial mode determination uses slightly stale location (typically <2 min old)
            // but fresh location arrives within seconds and corrects mode if needed
            val assignments = activeAssignments  // read on main (M6), used in the coroutine
            serviceScope.launch {
                try {
                    // Use getLastLocation (instant, never blocks) instead of getCurrentLocation (can hang 10-15s)
                    // This means we might use a slightly stale location (1-2 min old) but app opens instantly
                    val currentLocation = fusedLocationClient.lastLocation.await()
                    
                    if (currentLocation != null) {
                        // Check location quality before using it for initial mode
                        val quality = Constants.getLocationQuality(currentLocation)
                        val isTrustedLocation = quality != null && quality.trustScore >= 60
                        
                        if (!isTrustedLocation) {
                            Log.w("PeriodicLocationTrackingService", 
                                "Initial location quality too low (trust: ${quality?.trustScore}%), defaulting to ACTIVE mode for safety")
                            LocationFileLogger.w(
                                this@PeriodicLocationTrackingService,
                                "Service",
                                "Initial location quality insufficient (source: ${quality?.source?.label}, trust: ${quality?.trustScore}%), defaulting to ACTIVE mode"
                            )
                            startInitialMode(true)
                        } else {
                            // Check if worker is inside ANY geofence
                            val isInsideAny = assignments.any { assignment ->
                                val geofenceLocation = Location("geofence").apply {
                                    latitude = assignment.latitude
                                    longitude = assignment.longitude
                                }
                                val distance = currentLocation.distanceTo(geofenceLocation)
                                val inside = distance <= assignment.radius
                                
                                if (inside) {
                                    Log.d("PeriodicLocationTrackingService", 
                                        "Worker is inside geofence ${assignment.id.take(8)} (${distance.toInt()}m from center, source: ${quality.source.label})")
                                }
                                inside
                            }
                            
                            // Save the CORRECT initial state
                            sharedPrefs.edit()
                                .putBoolean(Constants.SHARED_PREFS_KEY_IS_INSIDE_GEOFENCE, isInsideAny)
                                .apply()
                            
                            // Start in the CORRECT mode from the beginning
                            startInitialMode(!isInsideAny)
                            
                            LocationFileLogger.i(
                                this@PeriodicLocationTrackingService,
                                "Service",
                                "Initial mode determined: ${if (isInsideAny) "PASSIVE (inside geofence)" else "ACTIVE (outside all geofences)"} (source: ${quality.source.label}, trust: ${quality.trustScore}%)"
                            )
                        }
                    } else {
                        // Couldn't get location - use safe default (ACTIVE)
                        Log.w("PeriodicLocationTrackingService", "No last location available, defaulting to ACTIVE mode")
                        LocationFileLogger.w(
                            this@PeriodicLocationTrackingService,
                            "Service",
                            "No initial location available, defaulting to ACTIVE mode (safe default)"
                        )
                        startInitialMode(true)
                    }
                } catch (e: Exception) {
                    Log.e("PeriodicLocationTrackingService", "Error determining initial mode: ${e.message}, defaulting to ACTIVE")
                    LocationFileLogger.e(
                        this@PeriodicLocationTrackingService,
                        "Service",
                        "Error determining initial mode: ${e.message}, defaulting to ACTIVE"
                    )
                    startInitialMode(true)
                }
            }
        }
    }

    private var lastGeofenceRegistrationTime: Long = 0L

    /** Adds the session geofences; on failure tries once more after 5 s. */
    private fun addSessionGeofences(request: GeofencingRequest, retryAfterFailure: Boolean) {
        try {
            geofencingClient.addGeofences(request, geofencePendingIntent).addOnSuccessListener {
                Log.d("PeriodicLocationTrackingService", "Geofences REGISTERED with BroadcastReceiver (Initial Trigger: ENTER).")
            }.addOnFailureListener {
                Log.e("PeriodicLocationTrackingService", "Geofence Registration FAILED: ${it.message}")
                LocationFileLogger.e(this, "Service", "Geofence registration failed: ${it.message}${if (retryAfterFailure) " - retrying in 5 s" else ""}")
                if (retryAfterFailure) {
                    mainHandler.postDelayed({
                        if (!destroyed && TrackingStarter.isTrackingSession(this) && !TrackingStarter.isPaused(this)) {
                            addSessionGeofences(request, retryAfterFailure = false)
                        }
                    }, 5_000L)
                }
            }
        } catch (e: SecurityException) {
            Log.e("PeriodicLocationTrackingService", "Security error during geofence reg: ${e.message}")
        }
    }

    /** Runs [block] on the main thread: now if already there, else posted. */
    private fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else mainHandler.post(block)
    }

    /**
     * First mode after a (re)start. If an exit verification was saved but no timeout runs in this
     * process (it was restarted), verify again with a fresh timeout; without a session the stale
     * flag is just cleared. Otherwise ACTIVE or PASSIVE as given.
     */
    private fun startInitialMode(active: Boolean) = onMain {
        val prefs = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        if (prefs.getBoolean(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING, false) && currentMode != TrackingMode.EXIT_PENDING) {
            if (TrackingStarter.isTrackingSession(this)) {
                LocationFileLogger.i(this, "Service", "Saved EXIT_PENDING without a running timeout - verifying the exit again")
                switchToMode(TrackingMode.EXIT_PENDING)
                return@onMain
            }
            prefs.edit().remove(Constants.SHARED_PREFS_KEY_IS_EXIT_PENDING).apply()
        }
        startLocationUpdates(active)
    }

    /**
     * Switch to a new tracking mode.
     * 
     * PASSIVE: Inside geofence - balanced power, 5-min updates
     * EXIT_PENDING: Verifying exit - HIGH ACCURACY GPS, 30-sec updates
     * ACTIVE: Outside geofence - high accuracy GPS, 1-min updates
     *
     * Always runs on the main thread (callers on Dispatchers.IO are posted there), so currentMode
     * and the location request are only touched from one thread.
     */
    private fun switchToMode(newMode: TrackingMode, force: Boolean = false) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            mainHandler.post { switchToMode(newMode, force) }
            return
        }
        if (destroyed) return
        if (currentMode == newMode && !force) {
            Log.d("PeriodicLocationTrackingService", "Already in $newMode mode. Skipping restart.")
            return
        }
        
        val oldMode = currentMode
        currentMode = newMode
        // The alarm fallback reads the mode to pick its gap threshold (1.5x the mode interval).
        getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putString(Constants.KEY_TRACKING_MODE, newMode.name)
            .apply()

        // Start the EXIT_PENDING time limit on entry; any other mode cancels it.
        mainHandler.removeCallbacks(exitPendingTimeout)
        if (newMode == TrackingMode.EXIT_PENDING) {
            mainHandler.postDelayed(exitPendingTimeout, Constants.EXIT_PENDING_TIMEOUT_MS)
        }
        
        LocationFileLogger.i(this, "Service", "Mode switched: $oldMode -> $newMode")
        Log.d("PeriodicLocationTrackingService", "Mode switch: $oldMode -> $newMode")
        
        // Manage force-check alarms based on mode
        when (newMode) {
            TrackingMode.PASSIVE -> {
                // Schedule independent AlarmManager force-checks to wake device from Doze
                ForceCheckAlarmScheduler.scheduleNextAlarm(applicationContext)
                Log.d("PeriodicLocationTrackingService", "Scheduled force-check alarms for PASSIVE mode")
            }
            TrackingMode.EXIT_PENDING, TrackingMode.ACTIVE -> {
                // Cancel force-check alarms - not needed when actively tracking
                ForceCheckAlarmScheduler.cancelAlarm(applicationContext)
                Log.d("PeriodicLocationTrackingService", "Cancelled force-check alarms - entering $newMode mode")
            }
        }
        
        fusedLocationClient.removeLocationUpdates(locationCallback)
        
        val (interval, priority, minUpdateInterval, maxUpdateDelay, minDistance) = when (newMode) {
            TrackingMode.PASSIVE -> {
                // PASSIVE: Worker on-site, stationary
                // Balanced power - WiFi/network OK, slow updates
                Tuple5(
                    Constants.PASSIVE_TRACKING_INTERVAL_MS,
                    Priority.PRIORITY_BALANCED_POWER_ACCURACY,
                    Constants.PASSIVE_TRACKING_INTERVAL_MS,
                    Constants.PASSIVE_TRACKING_INTERVAL_MS + 60_000L,
                    0f  // No distance filter when stationary
                )
            }
            TrackingMode.EXIT_PENDING -> {
                // EXIT_PENDING: Possible exit detected - FORCE GPS to verify
                // High accuracy GPS forced, FAST updates (30 sec)
                Tuple5(
                    Constants.EXIT_PENDING_INTERVAL_MS,
                    Priority.PRIORITY_HIGH_ACCURACY,  // FORCE GPS
                    Constants.EXIT_PENDING_INTERVAL_MS / 2,  // Allow faster updates
                    Constants.EXIT_PENDING_INTERVAL_MS,  // No batching delay
                    0f  // No distance filter - we need every update
                )
            }
            TrackingMode.ACTIVE -> {
                // ACTIVE: Worker traveling between sites
                // High accuracy GPS forced, regular updates (1 min)
                Tuple5(
                    Constants.ACTIVE_TRACKING_INTERVAL_MS,
                    Priority.PRIORITY_HIGH_ACCURACY,  // FORCE GPS
                    Constants.ACTIVE_TRACKING_INTERVAL_MS / 2,  // Allow faster updates
                    Constants.ACTIVE_TRACKING_INTERVAL_MS,  // No batching delay
                    // Only update when moved 20m (prevents stationary throttle). None while an
                    // automatic check-out candidate is open: it needs fixes while standing still.
                    if (autoCheckOutPending) 0f else 20f
                )
            }
        }
        
        val requestBuilder = LocationRequest.Builder(priority, interval)
            .setMinUpdateIntervalMillis(minUpdateInterval)
            .setMaxUpdateDelayMillis(maxUpdateDelay)
            .setWaitForAccurateLocation(false)  // Don't wait for perfect GPS lock
        
        if (minDistance > 0f) {
            requestBuilder.setMinUpdateDistanceMeters(minDistance)
        }
        
        val request = requestBuilder.build()

        try {
            fusedLocationClient.requestLocationUpdates(request, locationCallback, Looper.getMainLooper())
            Log.d("PeriodicLocationTrackingService", "Location updates started in $newMode mode (interval: ${interval/1000}s, priority: ${if (priority == Priority.PRIORITY_HIGH_ACCURACY) "HIGH_ACCURACY" else "BALANCED"})")
        } catch (e: SecurityException) { 
            Log.e("PeriodicLocationTrackingService", "Permission error starting location updates: $e") 
        }
    }
    
    // Helper data class for tuple returns
    private data class Tuple5<A, B, C, D, E>(val first: A, val second: B, val third: C, val fourth: D, val fifth: E)

    /**
     * DEPRECATED: Use switchToMode() instead.
     * Kept for backwards compatibility with old code paths.
     */
    private fun startLocationUpdates(active: Boolean) {
        switchToMode(if (active) TrackingMode.ACTIVE else TrackingMode.PASSIVE)
    }

    private fun showForegroundNotification(
        appPackageName: String,
        titleOverride: String? = null,
        textOverride: String? = null
    ): Boolean {
        // Class.forName can throw ClassNotFoundException on some Expo/EAS builds where
        // MainActivity lives at a different path - fall back to a generic launch intent.
        val notificationIntent = try {
            Intent(applicationContext, Class.forName("$appPackageName.MainActivity")
                .asSubclass(android.app.Activity::class.java))
        } catch (e: ClassNotFoundException) {
            Log.w("PeriodicLocationTrackingService", "MainActivity not found at $appPackageName.MainActivity, using fallback intent")
            applicationContext.packageManager.getLaunchIntentForPackage(appPackageName)
                ?: Intent(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_LAUNCHER) }
        }
        val pendingIntent = PendingIntent.getActivity(this, 0, notificationIntent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val iconResId = applicationContext.resources.getIdentifier("ic_launcher", "mipmap", appPackageName)

        val locationName = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            .getString(Constants.KEY_LOCATION_NAME, null)

        val contentTitle = titleOverride ?: if (!locationName.isNullOrBlank()) {
            LocalizedStrings.get(this, "workingAt", locationName)
        } else {
            LocalizedStrings.get(this, "sessionActive")
        }
        val contentText = textOverride ?: LocalizedStrings.get(this, "trackingActive")
        
        val notification = NotificationCompat.Builder(this, Constants.NOTIFICATION_CHANNEL_ID)
            .setContentTitle(contentTitle)
            .setContentText(contentText)
            .setSmallIcon(if (iconResId != 0) iconResId else android.R.drawable.ic_dialog_info)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()

        // Can throw if location permission was revoked (SecurityException) or if Android doesn't allow
        // a foreground service start right now (ForegroundServiceStartNotAllowedException, API 31+).
        // Crashing here takes the whole app down, so report failure and let the caller stop.
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(Constants.GEOFENCE_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            } else {
                startForeground(Constants.GEOFENCE_NOTIFICATION_ID, notification)
            }
            true
        } catch (e: Exception) {
            Log.e("PeriodicLocationTrackingService", "Could not start foreground service: ${e.message}")
            LocationFileLogger.e(this, "Service", "Could not start foreground tracking (permission revoked?): ${e.message}")
            false
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        // When the user swipes the app away, restart the service if a session is still active.
        val sharedPrefs = getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val workerId = sharedPrefs.getString(Constants.KEY_WORKER_ID, null)
        if (workerId != null) {
            Log.d("PeriodicLocationTrackingService", "App task removed with active session - scheduling restart.")
            val restartIntent = Intent(applicationContext, PeriodicLocationTrackingService::class.java)
            val pendingIntent = android.app.PendingIntent.getService(
                applicationContext, 1, restartIntent,
                android.app.PendingIntent.FLAG_ONE_SHOT or android.app.PendingIntent.FLAG_IMMUTABLE
            )
            val alarmManager = getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
            alarmManager.set(
                android.app.AlarmManager.ELAPSED_REALTIME_WAKEUP,
                android.os.SystemClock.elapsedRealtime() + 2000L,
                pendingIntent
            )
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        isRunning.set(false)
        destroyed = true
        // Also drops mode switches posted from coroutines, so nothing requests updates after this.
        mainHandler.removeCallbacksAndMessages(null)
        fusedLocationClient.removeLocationUpdates(locationCallback)
        BackgroundLocationManager.stopPeriodicUpdates(this)
        LocationAlarmScheduler.cancelAlarms(this)
        ForceCheckAlarmScheduler.cancelAlarm(this)  // Cancel force-check alarms
        serviceJob.cancel()
        Log.d("PeriodicLocationTrackingService", "Service destroyed.")
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(Constants.NOTIFICATION_CHANNEL_ID, Constants.NOTIFICATION_CHANNEL_NAME, NotificationManager.IMPORTANCE_LOW)
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }
}
