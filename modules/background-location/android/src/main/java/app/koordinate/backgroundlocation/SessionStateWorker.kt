package app.koordinate.backgroundlocation

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * While a session is tracked, asks the server every 15 minutes whether it is still open, so a
 * check-out made elsewhere (web, another device) stops tracking here. See "Session state check"
 * in AUTO_CHECKIN.md. Only "ended" acts; open, missing, errors and no network change nothing.
 */
class SessionStateWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    companion object {
        private const val TAG = "SessionStateWorker"
        private const val WORK_NAME = "session_state_check"
        private const val RPC_NAME = "get_work_session_state_from_device"

        fun enqueue(context: Context) {
            try {
                val request = PeriodicWorkRequestBuilder<SessionStateWorker>(15, TimeUnit.MINUTES)
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build()
                WorkManager.getInstance(context.applicationContext)
                    .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, request)
            } catch (e: Exception) {
                Log.e(TAG, "Could not schedule the session state check: ${e.message}")
            }
        }

        fun cancel(context: Context) {
            try {
                WorkManager.getInstance(context.applicationContext).cancelUniqueWork(WORK_NAME)
            } catch (e: Exception) {
                Log.e(TAG, "Could not cancel the session state check: ${e.message}")
            }
        }
    }

    override suspend fun doWork(): Result {
        val context = applicationContext
        if (!TrackingStarter.isTrackingSession(context)) return Result.success()
        val sessionId = TrackingStarter.currentSessionId(context)?.takeIf { it.isNotEmpty() } ?: return Result.success()

        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val workerId = prefs.getString(Constants.KEY_WORKER_ID, null)
        val url = prefs.getString(Constants.KEY_SUPABASE_URL, null)
        val key = prefs.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)
        if (workerId.isNullOrBlank() || url.isNullOrBlank() || key.isNullOrBlank()) return Result.success()

        val payload = JSONObject().apply {
            put("session_id", sessionId)
            put("worker_id", workerId)
            put("requested_at", AutoCheckInDb.isoUtc(System.currentTimeMillis()))
        }.toString()

        val response = try {
            SupabaseService(context, url, key, DeviceAuthenticator(context)).callSignedRpc(RPC_NAME, payload)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Session state check failed: ${e.message}")
            return Result.success()
        }
        if (response.result != SupabaseService.PushResult.SUCCESS) return Result.success()

        // The body is a JSON string: "open", "missing" or "ended".
        val body = response.body.orEmpty()
        if (!body.contains("ended") || body.contains("open") || body.contains("missing")) return Result.success()
        // The worker may have checked out and in again while the request ran.
        if (TrackingStarter.currentSessionId(context) != sessionId) return Result.success()

        LocationFileLogger.i(context, "SessionState", "Session ${sessionId.take(8)} ended on the server, stopping tracking")
        // stop() also cancels this work; nothing below suspends, so the event is still sent.
        TrackingStarter.stop(context)
        AutoCheckInEvents.emit(sessionId, "session_ended")
        return Result.success()
    }
}
