package app.koordinate.backgroundlocation

import android.content.Context
import android.location.Location
import android.os.SystemClock
import android.text.format.DateFormat
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.util.Date
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Automatic check-out (AUTO_CHECKIN.md, "Automatic check-out"). While a session is tracked,
 * every location fix of the tracking service goes through [onLocation]. Once the worker has been
 * clearly outside the last site of the session's day for 5 minutes (and at least 3 fixes) after
 * being inside it, [confirm] records an auto_checkouts row, stops tracking like stop() and uploads
 * it to end_work_session_from_device.
 */
object AutoCheckOutManager {
    private const val TAG = "AutoCheckOut"

    private const val MAX_FIX_AGE_MS = 2 * 60 * 1000L
    private const val MAX_ACCURACY_M = 100f
    private const val ACCURACY_ALLOWANCE_M = 50f
    private const val MIN_OUTSIDE_FIXES = 3
    private const val MIN_OUTSIDE_MS = 5 * 60 * 1000L

    private const val NOTIFICATION_ID_CHECKED_OUT = 22005
    private const val NOTIFICATION_ID_FAILED = 22006

    private const val RPC_NAME = "end_work_session_from_device"

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val confirming = AtomicBoolean(false)

    // ─── Configuration (called from JS) ─────────────────────────────────────

    fun configure(context: Context, config: AutoCheckOutConfig) {
        if (config.deviceToken.isNotEmpty() && config.deviceSecret.isNotEmpty()) {
            DeviceAuthenticator(context).storeCredentials(config.deviceToken, config.deviceSecret)
        }
        if (!config.enabled) {
            val wasEnabled = AutoCheckOutStore.config(context)?.enabled == true
            AutoCheckOutStore.disable(context)
            clearEvaluation(context)
            if (wasEnabled) log(context, "Turned off")
            return
        }
        val wasEnabled = AutoCheckOutStore.config(context)?.enabled == true
        AutoCheckOutStore.save(context, config)
        if (!wasEnabled) log(context, "Turned on: ${config.lastSites.size} days with a last site")
    }

    // ─── Session start / end (TrackingStarter) ──────────────────────────────

    /**
     * Session tracking starts. A session id different from the last tracked one gets today's
     * local date and a fresh state; resuming the same id keeps both.
     */
    fun onTrackingStart(context: Context, sessionId: String) {
        if (sessionId.isEmpty()) return
        synchronized(AutoCheckOutStore.lock) {
            if (AutoCheckOutStore.state(context)?.sessionId == sessionId) return
            AutoCheckOutStore.saveState(
                context, AutoCheckOutState(sessionId = sessionId, sessionLocalDate = AutoCheckInDb.localDate())
            )
        }
    }

    /** Any end of tracking (stop(), remote check-out, manual check-out, auto check-out). */
    fun onTrackingStopped(context: Context) = clearEvaluation(context)

    /** Clears arrived/candidate. The session id and its local date stay, see onTrackingStart. */
    private fun clearEvaluation(context: Context) {
        synchronized(AutoCheckOutStore.lock) {
            val state = AutoCheckOutStore.state(context) ?: return
            val cleared = state.clearedEvaluation()
            if (cleared != state) AutoCheckOutStore.saveState(context, cleared)
        }
    }

    /** An exit candidate is open for the tracked session (diagnostics, and the service keeps fixes coming). */
    fun isPending(context: Context): Boolean {
        if (AutoCheckOutStore.config(context)?.enabled != true) return false
        val sessionId = TrackingStarter.currentSessionId(context)?.takeIf { it.isNotEmpty() } ?: return false
        val state = synchronized(AutoCheckOutStore.lock) { AutoCheckOutStore.state(context) } ?: return false
        return state.sessionId == sessionId && state.hasCandidate && !state.done
    }

    // ─── Exit detection ─────────────────────────────────────────────────────

    /**
     * Runs on every fix the tracking service receives, before its upload throttle. Cheap: prefs
     * reads and one distance; the confirmation runs in a coroutine.
     */
    fun onLocation(context: Context, location: Location) {
        val config = AutoCheckOutStore.config(context) ?: return
        if (!config.enabled) return
        var confirmSessionId: String? = null

        synchronized(AutoCheckOutStore.lock) {
            if (!TrackingStarter.isTrackingSession(context)) return
            val sessionId = TrackingStarter.currentSessionId(context)?.takeIf { it.isNotEmpty() } ?: return
            val trackedWorker = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
                .getString(Constants.KEY_WORKER_ID, null)
            if (trackedWorker != config.workerId) return

            var state = AutoCheckOutStore.state(context)
            if (state == null || state.sessionId != sessionId) {
                // Tracking started before this build (no start() since): treat it as started today.
                state = AutoCheckOutState(sessionId = sessionId, sessionLocalDate = AutoCheckInDb.localDate())
                AutoCheckOutStore.saveState(context, state)
            }
            if (state.done) return
            val target = targetFor(config, state) ?: return
            val before = state
            if (state.targetAssignmentId != target.assignmentId) {
                // The day's last assignment changed: what we saw so far was about another site.
                state = state.clearedEvaluation().copy(targetAssignmentId = target.assignmentId)
            }

            // 1. Usable fix.
            if (!location.hasAccuracy() || location.accuracy <= 0f || location.accuracy > MAX_ACCURACY_M) return
            if (Constants.isMockLocation(location)) return
            val ageMs = (SystemClock.elapsedRealtimeNanos() - location.elapsedRealtimeNanos) / 1_000_000L
            if (ageMs > MAX_FIX_AGE_MS) return
            val fixTime = Constants.eventTimeFor(location)
            if (fixTime <= state.lastFixTime) return // the same (or an older) fix delivered again
            state = state.copy(lastFixTime = fixTime)

            // 2. Distance, same as auto check-in.
            val distance = FloatArray(1)
            Location.distanceBetween(location.latitude, location.longitude, target.latitude, target.longitude, distance)
            val d = distance[0]

            if (d <= target.radius) {
                // 3. Inside.
                if (state.hasCandidate) log(context, "Back at ${target.name} (${d.toInt()} m), check-out candidate dropped")
                if (!state.arrived) log(context, "Arrived at the last site ${target.name} (${d.toInt()} m)")
                state = state.copy(arrived = true, leftAt = 0L, outsideFixes = 0)
            } else if (d > target.radius + minOf(location.accuracy, ACCURACY_ALLOWANCE_M) && state.arrived) {
                // 4. Clearly outside after having been there.
                state = if (!state.hasCandidate) {
                    log(context, "Left the last site ${target.name} (${d.toInt()} m, accuracy ${location.accuracy.toInt()} m)")
                    state.copy(leftAt = fixTime, outsideFixes = 1)
                } else {
                    state.copy(outsideFixes = state.outsideFixes + 1)
                }
                state = state.copy(
                    lastLatitude = location.latitude,
                    lastLongitude = location.longitude,
                    lastAccuracy = location.accuracy
                )
            }
            // 5. Anything in between: neither inside nor outside.

            if (state != before) AutoCheckOutStore.saveState(context, state)

            // 6. Confirmed?
            if (isConfirmed(state)) confirmSessionId = sessionId
        }

        val sessionId = confirmSessionId ?: return
        if (!confirming.compareAndSet(false, true)) return
        scope.launch {
            try {
                confirm(context.applicationContext, sessionId)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                LocationFileLogger.e(context, "AutoCheckOut", "Automatic check-out failed: ${e.message}")
            } finally {
                confirming.set(false)
            }
        }
    }

    private fun isConfirmed(state: AutoCheckOutState): Boolean =
        !state.done && state.arrived && state.hasCandidate && state.outsideFixes >= MIN_OUTSIDE_FIXES &&
            state.lastFixTime - state.leftAt >= MIN_OUTSIDE_MS

    private fun targetFor(config: AutoCheckOutConfig, state: AutoCheckOutState): AutoCheckOutSite? =
        config.lastSites.firstOrNull { it.assignedDate == state.sessionLocalDate && it.radius > 0f }

    // ─── Confirmation ───────────────────────────────────────────────────────

    private suspend fun confirm(context: Context, sessionId: String) {
        var target: AutoCheckOutSite? = null
        var endMs = 0L
        var config: AutoCheckOutConfig? = null

        // Serialized with auto check-in work.
        AutoCheckInManager.checkInMutex.withLock {
            val cfg = AutoCheckOutStore.config(context)
            if (cfg == null || !cfg.enabled) return
            // Atomic with stop(): a manual check-out either happens before (we see another or no
            // session and do nothing) or after we stopped tracking.
            synchronized(TrackingStarter.stopLock) {
                if (!TrackingStarter.isTrackingSession(context) || TrackingStarter.currentSessionId(context) != sessionId) {
                    log(context, "Check-out of ${sessionId.take(8)} dropped: no longer tracked")
                    return
                }
                val trackedWorker = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
                    .getString(Constants.KEY_WORKER_ID, null)
                if (trackedWorker != cfg.workerId) return
                val state = synchronized(AutoCheckOutStore.lock) { AutoCheckOutStore.state(context) }
                if (state == null || state.sessionId != sessionId || !isConfirmed(state)) return
                val site = targetFor(cfg, state)?.takeIf { it.assignmentId == state.targetAssignmentId } ?: return

                val id = sessionId.lowercase()
                val endTime = AutoCheckInDb.isoUtc(state.leftAt)
                val payload = JSONObject().apply {
                    put("session_id", id)
                    put("worker_id", cfg.workerId)
                    put("assignment_id", site.assignmentId)
                    put("end_time", endTime)
                    put("latitude", state.lastLatitude)
                    put("longitude", state.lastLongitude)
                    put("accuracy", state.lastAccuracy.toDouble())
                }.toString()
                val result = AutoCheckOutDb(context).insert(
                    AutoCheckOutRow(
                        sessionId = id, payload = payload, workerId = cfg.workerId,
                        assignmentId = site.assignmentId, endTime = endTime, status = AutoCheckOutDb.STATUS_QUEUED
                    )
                )
                when (result) {
                    AutoCheckOutDb.INSERT_EXISTS -> {
                        // A second confirmation for the same session is ignored.
                        markDone(context, sessionId)
                        log(context, "Check-out of ${sessionId.take(8)} already recorded, ignored")
                        return
                    }
                    AutoCheckOutDb.INSERT_FAILED -> {
                        // Next fix tries again.
                        LocationFileLogger.e(context, "AutoCheckOut", "Could not save the check-out of ${sessionId.take(8)} locally")
                        return
                    }
                }
                AutoCheckInUploadWorker.enqueue(context)
                log(context, "Checked out automatically at ${site.name}, end $endTime (session ${sessionId.take(8)})")

                // Stop like stop(): marks the auto check-in ended, clears the state, re-arms auto check-in.
                TrackingStarter.stop(context)
                target = site
                endMs = state.leftAt
                config = cfg
            }
        }

        val site = target ?: return
        val cfg = config ?: return
        AutoCheckInManager.notify(
            context, NOTIFICATION_ID_CHECKED_OUT,
            LocalizedStrings.get(context, "autoCheckedOutTitle"),
            LocalizedStrings.get(context, "autoCheckedOutBody", site.name, DateFormat.getTimeFormat(context).format(Date(endMs)))
        )
        AutoCheckInEvents.emit(sessionId.lowercase(), "checked_out")

        // Upload now (auto check-ins first, so the session exists on the server); a retryable
        // result schedules the background worker.
        if (cfg.supabaseUrl.isBlank() || cfg.supabaseKey.isBlank()) return
        try {
            SupabaseService(context, cfg.supabaseUrl, cfg.supabaseKey, DeviceAuthenticator(context)).flushPendingEvents()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Upload deferred: ${e.message}")
        }
    }

    private fun markDone(context: Context, sessionId: String) {
        synchronized(AutoCheckOutStore.lock) {
            val state = AutoCheckOutStore.state(context) ?: return
            if (state.sessionId == sessionId) AutoCheckOutStore.saveState(context, state.copy(done = true))
        }
    }

    // ─── Upload ─────────────────────────────────────────────────────────────

    /**
     * Sends queued check-outs, oldest first. Shares the auto check-in upload lock. Returns how many
     * the server ended. "missing" (session not on the server yet) and retryable failures keep the
     * row queued and schedule AutoCheckInUploadWorker.
     */
    suspend fun flushPending(context: Context, service: SupabaseService): Int = AutoCheckInManager.uploadMutex.withLock {
        val db = AutoCheckOutDb(context)
        var ended = 0
        for (row in db.queued()) {
            val response = service.callSignedRpc(RPC_NAME, row.payload)
            val body = response.body.orEmpty()
            val status = when (response.result) {
                SupabaseService.PushResult.SUCCESS -> when {
                    // Check already_ended before ended: the first contains the second.
                    body.contains("already_ended") -> AutoCheckOutDb.STATUS_ALREADY_ENDED
                    body.contains("missing") -> {
                        // The session isn't on the server yet (offline check-in). Try the next row.
                        log(context, "Check-out ${row.sessionId.take(8)}: session not on the server yet, retrying later")
                        AutoCheckInUploadWorker.enqueue(context)
                        continue
                    }
                    body.contains("ended") -> AutoCheckOutDb.STATUS_ENDED
                    else -> null
                }
                SupabaseService.PushResult.REJECTED -> AutoCheckOutDb.STATUS_REJECTED
                SupabaseService.PushResult.RETRYABLE -> null
            }
            if (status == null) {
                if (response.result == SupabaseService.PushResult.SUCCESS) {
                    Log.w(TAG, "Unexpected response for ${row.sessionId.take(8)}: $body. Retrying later.")
                }
                AutoCheckInUploadWorker.enqueue(context)
                break
            }
            if (!db.setStatusFromQueued(row.sessionId, status)) continue
            when (status) {
                AutoCheckOutDb.STATUS_ENDED -> {
                    ended++
                    AutoCheckInEvents.emit(row.sessionId, "checkout_synced")
                }
                AutoCheckOutDb.STATUS_ALREADY_ENDED -> {
                    log(context, "Check-out ${row.sessionId.take(8)}: session was already ended")
                    AutoCheckInEvents.emit(row.sessionId, "checkout_already_ended")
                }
                AutoCheckOutDb.STATUS_REJECTED -> {
                    LocationFileLogger.w(context, "AutoCheckOut", "Server refused check-out ${row.sessionId.take(8)}")
                    val siteName = AutoCheckOutStore.config(context)?.lastSites
                        ?.firstOrNull { it.assignmentId == row.assignmentId }?.name
                    AutoCheckInManager.notify(
                        context, NOTIFICATION_ID_FAILED,
                        LocalizedStrings.get(context, "autoCheckOutFailedTitle"),
                        LocalizedStrings.get(context, "autoCheckOutFailedBody", siteName)
                    )
                    AutoCheckInEvents.emit(row.sessionId, "checkout_rejected")
                }
            }
        }
        ended
    }

    // ─── Helpers ────────────────────────────────────────────────────────────

    private fun log(context: Context, message: String) {
        Log.d(TAG, message)
        LocationFileLogger.i(context, "AutoCheckOut", message)
    }
}
