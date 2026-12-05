package app.koordinate.backgroundlocation

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.os.Build
import android.os.Looper
import android.os.SystemClock
import android.text.format.DateFormat
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.gson.Gson
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.util.Date
import java.util.UUID

/**
 * Automatic check-in, run entirely in native code so it works with the app closed or swiped away.
 * See AUTO_CHECKIN.md for the contract.
 *
 * 1. arm(): one geofence per upcoming work site, DWELL after 60 s inside. INITIAL_TRIGGER_DWELL also
 *    fires when the worker is already inside when the geofences are registered.
 * 2. handleDwell(): runs in PeriodicLocationTrackingService (ACTION_AUTO_CHECKIN). Picks today's
 *    assignment for the site, confirms the position, writes an auto_checkins row (status 0),
 *    starts session tracking, posts a notification and tries to upload.
 * 3. flushPending(): sends queued check-ins to start_work_session_from_device. Runs from every
 *    SupabaseService.flushPendingEvents() and from AutoCheckInUploadWorker.
 */
object AutoCheckInManager {
    private const val TAG = "AutoCheckIn"

    private const val DWELL_MS = 60_000
    private const val MAX_SITES = 20
    private const val SAMPLE_TIMEOUT_MS = 60_000L
    private const val SAMPLE_INTERVAL_MS = 2_000L
    private const val MAX_FIX_AGE_MS = 2 * 60 * 1000L
    private const val MAX_ACCURACY_M = 100f
    // Must match c_max_accuracy_allowance in start_work_session_from_device.
    private const val ACCURACY_ALLOWANCE_M = 50f
    // Last known position used at check-out to find the site the worker is at.
    private const val MAX_LAST_FIX_AGE_MS = 10 * 60 * 1000L
    private const val MAX_LAST_FIX_ACCURACY_M = 100f

    private const val CHANNEL_ID = "koordinate_auto_checkin"
    private const val NOTIFICATION_ID_CHECKED_IN = 22001
    private const val NOTIFICATION_ID_FAILED = 22002
    private const val NOTIFICATION_ID_OPEN_SESSION = 22003
    private const val NOTIFICATION_ID_DISABLED = 22004

    private const val RPC_NAME = "start_work_session_from_device"

    // Shared with AutoCheckOutManager: check-out confirmation is serialized with check-in work,
    // and check-out uploads share the upload lock.
    internal val checkInMutex = Mutex()
    internal val uploadMutex = Mutex()
    private val gson = Gson()

    // ─── Configuration (called from JS) ─────────────────────────────────────

    fun configure(context: Context, config: AutoCheckInConfig) {
        if (config.deviceToken.isNotEmpty() && config.deviceSecret.isNotEmpty()) {
            DeviceAuthenticator(context).storeCredentials(config.deviceToken, config.deviceSecret)
        }
        // Switched off for missing permissions: keep the config, stay off until the app clears the reason.
        val disabledReason = AutoCheckInStore.disabledReason(context)
        if (disabledReason != null) {
            AutoCheckInStore.save(context, config, enable = false)
            log(context, "Config saved, not enabled: disabled for missing $disabledReason permission")
            return
        }
        AutoCheckInStore.save(context, config)
        arm(context)
    }

    fun disable(context: Context) {
        AutoCheckInStore.disable(context)
        removeRegisteredGeofences(context) {}
    }

    /**
     * A permission auto check-in needs is missing ([reason] = "location" or "notifications"):
     * switch off, remove the geofences, tell the worker and the app.
     */
    fun disableForPermissions(context: Context, reason: String) {
        AutoCheckInStore.disable(context)
        AutoCheckInStore.setDisabledReason(context, reason)
        removeRegisteredGeofences(context) {}
        LocationFileLogger.w(context, "AutoCheckIn", "Turned off: $reason permission missing")
        if (NotificationManagerCompat.from(context).areNotificationsEnabled()) {
            notify(
                context, NOTIFICATION_ID_DISABLED,
                LocalizedStrings.get(context, "autoCheckInDisabledTitle"),
                LocalizedStrings.get(context, "autoCheckInDisabledBody")
            )
        }
        AutoCheckInEvents.emit("", "disabled_permissions")
    }

    /** Null when auto check-in has the permissions it needs, else "location" or "notifications". */
    fun hasAutoCheckInPermissions(context: Context): String? {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val background = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!fine || !background) return "location"
        val postGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled() || !postGranted) return "notifications"
        return null
    }

    /** Runs the permission check; switches off and returns false if something is missing. */
    private fun checkPermissionsOrDisable(context: Context): Boolean {
        val missing = hasAutoCheckInPermissions(context) ?: return true
        disableForPermissions(context, missing)
        return false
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
        clearPassiveLeftovers(context)
        if (!checkPermissionsOrDisable(context)) return

        val today = AutoCheckInDb.localDate()
        val siteKeys = config.assignments
            .filter { it.assignedDate >= today }
            .sortedBy { it.assignedDate }
            .map { it.siteKey }
            .distinct()
        val sites = siteKeys.mapNotNull { key -> config.sites.firstOrNull { it.key == key } }.take(MAX_SITES)

        val client = LocationServices.getGeofencingClient(context)
        val pendingIntent = TrackingStarter.geofencePendingIntent(context)
        // No session is tracked, so every geofence on this PendingIntent is ours or a leftover
        // (the old passive build used plain assignment IDs). Remove them all, then add ours.
        client.removeGeofences(pendingIntent).addOnCompleteListener {
            AutoCheckInStore.setRegisteredGeofenceIds(context, emptyList())
            if (TrackingStarter.isTrackingSession(context)) {
                Log.d(TAG, "arm: a session started meanwhile, not adding auto check-in geofences.")
                return@addOnCompleteListener
            }
            if (sites.isEmpty()) {
                Log.d(TAG, "arm: no upcoming sites.")
                return@addOnCompleteListener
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
                client.addGeofences(request, pendingIntent)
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

    /** The old passive-monitoring build left these in the tracking prefs. Only called while no session is tracked. */
    private fun clearPassiveLeftovers(context: Context) {
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        if (!prefs.contains(Constants.KEY_IS_PASSIVE_MONITORING)) return
        // It also wrote worker_id and the geofence list without an assignment; those would make
        // the service and receivers think a session is open.
        prefs.edit()
            .remove(Constants.KEY_IS_PASSIVE_MONITORING)
            .remove(Constants.KEY_WORKER_ID)
            .remove(Constants.SHARED_PREFS_KEY_GEOFENCE_ASSIGNMENTS)
            .apply()
        LocationFileLogger.i(context, "AutoCheckIn", "Removed passive-monitoring leftovers")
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

    /** Site name for a geofence request ID ("auto:<siteKey>"), for the "verifying" notification. */
    fun siteNameForGeofenceId(context: Context, geofenceId: String): String? {
        val key = geofenceId.removePrefix(AutoCheckInStore.GEOFENCE_ID_PREFIX)
        return AutoCheckInStore.config(context)?.sites?.firstOrNull { it.key == key }?.name
    }

    // ─── Check-in ───────────────────────────────────────────────────────────

    /**
     * The check from AUTO_CHECKIN.md, steps 1-11. Runs in PeriodicLocationTrackingService after a
     * DWELL on an auto check-in geofence. One at a time.
     */
    /** True while an arrival is being checked (position sampling etc.). Read by getDiagnostics. */
    val inProgress = java.util.concurrent.atomic.AtomicBoolean(false)

    suspend fun handleDwell(context: Context, geofenceIds: List<String>, triggering: Location?) {
        inProgress.set(true)
        try {
            handleDwellLocked(context, geofenceIds, triggering)
        } finally {
            inProgress.set(false)
        }
    }

    private suspend fun handleDwellLocked(context: Context, geofenceIds: List<String>, triggering: Location?): Unit = checkInMutex.withLock {
        // 1. Enabled and configured.
        val config = AutoCheckInStore.config(context)
        if (!AutoCheckInStore.isEnabled(context) || config == null) return@withLock
        if (!checkPermissionsOrDisable(context)) return@withLock
        val db = AutoCheckInDb(context)
        val today = AutoCheckInDb.localDate()

        // 2. Already checked in.
        if (isAlreadyCheckedIn(context, db, today)) {
            log(context, "Ignored: already checked in")
            return@withLock
        }

        // 3. Sites that already had a session or an attempt today are skipped. This also stops a
        //    re-check-in after a check-out on site.
        val siteKeys = geofenceIds.map { it.removePrefix(AutoCheckInStore.GEOFENCE_ID_PREFIX) }.distinct()
        val openSites = siteKeys.filterNot { isSiteSkipped(config, db, it, today) }
        if (openSites.isEmpty()) {
            log(context, "Ignored: already a session or attempt today at ${siteKeys.joinToString()}")
            return@withLock
        }

        // 4. Today's assignment at the site, first by sortKey.
        val assignment = config.assignments
            .filter { it.assignedDate == today && it.siteKey in openSites }
            .minByOrNull { it.sortKey }
        if (assignment == null) {
            log(context, "Ignored: no assignment today at ${openSites.joinToString()}")
            return@withLock
        }
        val site = config.sites.firstOrNull { it.key == assignment.siteKey } ?: return@withLock

        // 5. Confirm the position.
        val fix = sampleFix(context, site, triggering) ?: return@withLock

        // 6. Check again: the worker may have tapped Check In while we waited for the position.
        if (isAlreadyCheckedIn(context, db, today) || isSiteSkipped(config, db, site.key, today)) {
            log(context, "Not checked in automatically: already checked in")
            return@withLock
        }

        // 7. Record the check-in locally first, so it survives no signal and a killed process.
        val sessionId = UUID.randomUUID().toString()
        val startMs = System.currentTimeMillis()
        val startTime = AutoCheckInDb.isoUtc(startMs)
        val payload = JSONObject().apply {
            put("id", sessionId)
            put("worker_id", config.workerId)
            put("company_id", config.companyId)
            put("assignment_id", assignment.id)
            put("start_time", startTime)
            put("local_date", today)
            put("latitude", fix.latitude)
            put("longitude", fix.longitude)
            put("accuracy", fix.accuracy.toDouble())
        }.toString()
        val inserted = db.insert(
            AutoCheckInRow(
                id = sessionId, payload = payload, workerId = config.workerId, companyId = config.companyId,
                assignmentId = assignment.id, siteKey = site.key, localDate = today, startTime = startTime,
                assignedDate = assignment.assignedDate, sortKey = assignment.sortKey, refId = assignment.refId,
                refType = assignment.refType, status = AutoCheckInDb.STATUS_QUEUED, ended = 0
            )
        )
        if (!inserted) {
            log(context, "Not checked in: could not save the session locally")
            return@withLock
        }
        AutoCheckInUploadWorker.enqueue(context)
        log(context, "Checked in at ${site.name} (session ${sessionId.take(8)})")

        // 8. Start session tracking with all of today's sites, like the app does at check-in.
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

        // 9. Notification.
        notify(
            context, NOTIFICATION_ID_CHECKED_IN,
            LocalizedStrings.get(context, "autoCheckedInTitle"),
            LocalizedStrings.get(context, "autoCheckedInBody", site.name, DateFormat.getTimeFormat(context).format(Date(startMs)))
        )

        // 10. Tell the app.
        AutoCheckInEvents.emit(sessionId, "checked_in")

        // 11. Upload now; a retryable result schedules the background worker.
        try {
            flushPending(context, SupabaseService(context, config.supabaseUrl, config.supabaseKey, DeviceAuthenticator(context)))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Upload deferred: ${e.message}")
        }
    }

    /** Checked in = a session is tracked natively, or today's auto check-in is queued/created and not ended. */
    private fun isAlreadyCheckedIn(context: Context, db: AutoCheckInDb, today: String): Boolean =
        TrackingStarter.isTrackingSession(context) || db.hasOpenCheckIn(today)

    /**
     * Cheap checks the geofence receiver runs before starting the foreground service, so a re-arm
     * on a site that needs nothing doesn't flash a "Confirming your arrival" notification.
     */
    fun isWorthChecking(context: Context, geofenceIds: List<String>): Boolean {
        val config = AutoCheckInStore.config(context)
        if (!AutoCheckInStore.isEnabled(context) || config == null) return false
        if (!checkPermissionsOrDisable(context)) return false
        val db = AutoCheckInDb(context)
        val today = AutoCheckInDb.localDate()
        if (isAlreadyCheckedIn(context, db, today)) return false
        val openSites = geofenceIds.map { it.removePrefix(AutoCheckInStore.GEOFENCE_ID_PREFIX) }
            .distinct()
            .filterNot { isSiteSkipped(config, db, it, today) }
        return config.assignments.any { it.assignedDate == today && it.siteKey in openSites }
    }

    private fun isSiteSkipped(config: AutoCheckInConfig, db: AutoCheckInDb, siteKey: String, today: String): Boolean =
        (config.today == today && siteKey in config.sitesWithSessionToday) || db.isSiteUsed(siteKey, today)

    // ─── Sites used today ───────────────────────────────────────────────────

    /**
     * The worker was at this assignment's site while checked in: the session started there, or
     * they arrived there during the session (one session covers the whole day). No automatic
     * check-in there today, so checking out there doesn't check them in again.
     */
    fun recordSiteVisited(context: Context, assignmentId: String) {
        val siteKey = AutoCheckInStore.config(context)?.assignments?.firstOrNull { it.id == assignmentId }?.siteKey ?: return
        val today = AutoCheckInDb.localDate()
        val db = AutoCheckInDb(context)
        if (db.isSiteUsed(siteKey, today)) return
        db.recordUsedSite(siteKey, today)
        log(context, "Site $siteKey visited during the session: no auto check-in there today")
    }

    /**
     * At the end of a session: marks the sites at the last known position as used today, in case
     * the arrival there was never confirmed during the session. [then] always runs, once.
     */
    fun recordSitesAtLastLocation(context: Context, then: () -> Unit) {
        val sites = AutoCheckInStore.config(context)?.sites.orEmpty()
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (sites.isEmpty() || !fine) {
            then()
            return
        }
        try {
            LocationServices.getFusedLocationProviderClient(context).lastLocation
                .addOnCompleteListener { task ->
                    try {
                        val location = if (task.isSuccessful) task.result else null
                        if (location != null) recordSitesAt(context, location, sites)
                    } catch (e: Exception) {
                        Log.w(TAG, "Could not check the last position at check-out: ${e.message}")
                    }
                    then()
                }
        } catch (e: Exception) {
            Log.w(TAG, "Could not read the last position at check-out: ${e.message}")
            then()
        }
    }

    private fun recordSitesAt(context: Context, location: Location, sites: List<AutoCheckInSite>) {
        if (!location.hasAccuracy() || location.accuracy > MAX_LAST_FIX_ACCURACY_M) return
        if (Constants.isMockLocation(location)) return
        val ageMs = (SystemClock.elapsedRealtimeNanos() - location.elapsedRealtimeNanos) / 1_000_000L
        if (ageMs > MAX_LAST_FIX_AGE_MS) return
        val today = AutoCheckInDb.localDate()
        val db = AutoCheckInDb(context)
        val distance = FloatArray(1)
        for (site in sites) {
            Location.distanceBetween(location.latitude, location.longitude, site.latitude, site.longitude, distance)
            if (distance[0] > site.radius + minOf(location.accuracy, 50f)) continue
            if (db.isSiteUsed(site.key, today)) continue
            db.recordUsedSite(site.key, today)
            log(context, "Checked out at ${site.name ?: site.key}: no auto check-in there today")
        }
    }

    /** Why [location] can't confirm the arrival, or null if it can. */
    private fun rejectReason(location: Location, site: AutoCheckInSite): String? {
        if (!location.hasAccuracy() || location.accuracy > MAX_ACCURACY_M) return "accuracy ${location.accuracy.toInt()} m"
        val ageMs = (SystemClock.elapsedRealtimeNanos() - location.elapsedRealtimeNanos) / 1_000_000L
        if (ageMs > MAX_FIX_AGE_MS) return "fix ${ageMs / 1000} s old"
        // Fake GPS: no automatic check-in. The worker can still check in by hand, which flags it.
        if (Constants.isMockLocation(location)) return "mock location"
        val distance = FloatArray(1)
        Location.distanceBetween(location.latitude, location.longitude, site.latitude, site.longitude, distance)
        if (distance[0] > site.radius + minOf(location.accuracy, ACCURACY_ALLOWANCE_M)) {
            return "${distance[0].toInt()} m from site, radius ${site.radius.toInt()} m"
        }
        return null
    }

    /**
     * Samples high-accuracy locations for up to 60 s and returns the first one that confirms the
     * worker is at [site]. The geofence's triggering location is tried first.
     */
    private suspend fun sampleFix(context: Context, site: AutoCheckInSite, triggering: Location?): Location? {
        var lastReason: String? = null
        if (triggering != null) {
            lastReason = rejectReason(triggering, site) ?: return triggering
        }

        val client = LocationServices.getFusedLocationProviderClient(context)
        val fixes = Channel<Location>(Channel.UNLIMITED)
        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                result.locations.forEach { fixes.trySend(it) }
            }
        }
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, SAMPLE_INTERVAL_MS)
            .setMinUpdateIntervalMillis(1_000L)
            .setDurationMillis(SAMPLE_TIMEOUT_MS)
            .build()
        try {
            client.requestLocationUpdates(request, callback, Looper.getMainLooper()).await()
            val accepted = withTimeoutOrNull(SAMPLE_TIMEOUT_MS) {
                for (location in fixes) {
                    val reason = rejectReason(location, site) ?: return@withTimeoutOrNull location
                    lastReason = reason
                }
                null
            }
            if (accepted == null) {
                log(context, "Not checked in at ${site.name}: no confirming position in 60 s (last: ${lastReason ?: "no fix"})")
            }
            return accepted
        } catch (e: CancellationException) {
            throw e
        } catch (e: SecurityException) {
            log(context, "Not checked in: location permission missing")
            return null
        } catch (e: Exception) {
            log(context, "Not checked in: location updates failed: ${e.message}")
            return null
        } finally {
            client.removeLocationUpdates(callback)
            fixes.close()
        }
    }

    // ─── Upload ─────────────────────────────────────────────────────────────

    /**
     * Sends queued check-ins, oldest first. Returns how many the server created. Serialized: a
     * second caller waits for the first to finish. A retryable failure stops the loop and
     * schedules AutoCheckInUploadWorker.
     */
    suspend fun flushPending(context: Context, service: SupabaseService): Int = uploadMutex.withLock {
        val db = AutoCheckInDb(context)
        var created = 0
        for (row in db.queued()) {
            val response = service.callSignedRpc(RPC_NAME, row.payload)
            val body = response.body.orEmpty()
            val status = when (response.result) {
                SupabaseService.PushResult.SUCCESS -> when {
                    // The time is already covered by another session: drop it like already_checked_in.
                    body.contains("duplicate") -> AutoCheckInDb.STATUS_ALREADY_CHECKED_IN
                    body.contains("open_session_earlier") -> AutoCheckInDb.STATUS_OPEN_SESSION_EARLIER
                    body.contains("already_checked_in") -> AutoCheckInDb.STATUS_ALREADY_CHECKED_IN
                    body.contains("created") -> AutoCheckInDb.STATUS_CREATED
                    else -> null
                }
                SupabaseService.PushResult.REJECTED -> AutoCheckInDb.STATUS_REJECTED
                SupabaseService.PushResult.RETRYABLE -> null
            }
            if (status == null) {
                if (response.result == SupabaseService.PushResult.SUCCESS) {
                    Log.w(TAG, "Unexpected response for ${row.id.take(8)}: $body. Retrying later.")
                }
                AutoCheckInUploadWorker.enqueue(context)
                break
            }
            if (!db.setStatusFromQueued(row.id, status)) continue
            when (status) {
                AutoCheckInDb.STATUS_CREATED -> {
                    created++
                    AutoCheckInEvents.emit(row.id, "synced")
                }
                AutoCheckInDb.STATUS_ALREADY_CHECKED_IN -> {
                    if (body.contains("duplicate")) {
                        // No open session on the server for this one: don't keep tracking it.
                        log(context, "Auto check-in ${row.id.take(8)}: time already covered by another session")
                        stopTrackingIfCurrent(context, row.id)
                    } else {
                        // Checked in some other way in the meantime. Keep tracking, say nothing.
                        log(context, "Auto check-in ${row.id.take(8)}: already checked in")
                    }
                    AutoCheckInEvents.emit(row.id, "already_checked_in")
                }
                AutoCheckInDb.STATUS_OPEN_SESSION_EARLIER -> {
                    LocationFileLogger.w(context, "AutoCheckIn", "Auto check-in ${row.id.take(8)}: open session from an earlier day")
                    stopTrackingIfCurrent(context, row.id)
                    notify(
                        context, NOTIFICATION_ID_OPEN_SESSION,
                        LocalizedStrings.get(context, "autoCheckInOpenSessionTitle"),
                        LocalizedStrings.get(context, "autoCheckInOpenSessionBody")
                    )
                    AutoCheckInEvents.emit(row.id, "open_session_earlier")
                }
                AutoCheckInDb.STATUS_REJECTED -> {
                    LocationFileLogger.w(context, "AutoCheckIn", "Server refused auto check-in ${row.id.take(8)}")
                    stopTrackingIfCurrent(context, row.id)
                    // Already checked out: the app keeps the hours and uploads them; nothing to ask.
                    if (row.ended == 0) {
                        val siteName = AutoCheckInStore.config(context)?.sites?.firstOrNull { it.key == row.siteKey }?.name
                        notify(
                            context, NOTIFICATION_ID_FAILED,
                            LocalizedStrings.get(context, "autoCheckInFailedTitle"),
                            LocalizedStrings.get(context, "autoCheckInFailedBody", siteName)
                        )
                    }
                    AutoCheckInEvents.emit(row.id, "rejected")
                }
            }
        }
        created
    }

    /** App side: cancel a queued auto check-in (status 0 → 5). Returns whether it changed. */
    suspend fun cancel(context: Context, sessionId: String): Boolean {
        val changed = uploadMutex.withLock {
            AutoCheckInDb(context).setStatusFromQueued(sessionId, AutoCheckInDb.STATUS_CANCELLED)
        }
        if (changed) {
            log(context, "Auto check-in ${sessionId.take(8)} cancelled by the app")
            stopTrackingIfCurrent(context, sessionId)
        }
        return changed
    }

    private fun stopTrackingIfCurrent(context: Context, sessionId: String) {
        if (TrackingStarter.currentSessionId(context) == sessionId) {
            TrackingStarter.stop(context)
        }
    }

    // ─── Helpers ────────────────────────────────────────────────────────────

    private fun log(context: Context, message: String) {
        Log.d(TAG, message)
        LocationFileLogger.i(context, "AutoCheckIn", message)
    }

    /** Posts on the auto check-in channel (also used by AutoCheckOutManager). */
    internal fun notify(context: Context, id: Int, title: String, body: String) {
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
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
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
