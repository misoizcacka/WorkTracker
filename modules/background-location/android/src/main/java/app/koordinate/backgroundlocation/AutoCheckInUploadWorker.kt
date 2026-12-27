package app.koordinate.backgroundlocation

import android.content.Context
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Background upload of everything queued natively (auto check-ins, auto check-outs, location
 * events) when the app isn't running (no signal at the time, server down, session not on the
 * server yet). One unique job that waits for a network; enqueued after every insert of an auto
 * check-in/out and whenever an upload fails retryably. Runs the shared
 * SupabaseService.flushPendingEvents().
 */
class AutoCheckInUploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    companion object {
        private const val TAG = "AutoCheckInUpload"
        private const val WORK_NAME = "auto_checkin_upload"

        fun enqueue(context: Context) {
            try {
                val request = OneTimeWorkRequestBuilder<AutoCheckInUploadWorker>()
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                    .build()
                WorkManager.getInstance(context.applicationContext)
                    .enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.KEEP, request)
            } catch (e: Exception) {
                Log.e(TAG, "Could not schedule auto check-in upload: ${e.message}")
            }
        }

        fun cancel(context: Context) {
            try {
                WorkManager.getInstance(context.applicationContext).cancelUniqueWork(WORK_NAME)
            } catch (e: Exception) {
                Log.e(TAG, "Could not cancel the upload worker: ${e.message}")
            }
        }
    }

    override suspend fun doWork(): Result {
        val context = applicationContext
        val unsent = try { LocalDataPurger.unsentCount(context) } catch (e: Exception) { return Result.retry() }
        if (unsent == 0) return Result.success()
        // No device credentials (signed out, or never set up): nothing can be signed, do nothing.
        if (DeviceAuthenticator(context).deviceToken == null) {
            Log.d(TAG, "No device credentials, nothing to upload.")
            return Result.success()
        }

        val config = AutoCheckInStore.config(context)
        // Automatic check-out can be on without automatic check-in, so its config is a source too.
        val checkOutConfig = AutoCheckOutStore.config(context)
        val prefs = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
        val url = config?.supabaseUrl?.takeIf { it.isNotBlank() }
            ?: checkOutConfig?.supabaseUrl?.takeIf { it.isNotBlank() }
            ?: prefs.getString(Constants.KEY_SUPABASE_URL, null)
        val key = config?.supabaseKey?.takeIf { it.isNotBlank() }
            ?: checkOutConfig?.supabaseKey?.takeIf { it.isNotBlank() }
            ?: prefs.getString(Constants.KEY_SUPABASE_PUBLISHABLE_KEY, null)
        if (url.isNullOrBlank() || key.isNullOrBlank()) {
            // Auto check-in was switched off and no session is tracked. The app uploads the rest.
            LocationFileLogger.w(context, "AutoCheckIn", "Upload worker: no Supabase config, giving up for now")
            return Result.failure()
        }

        return try {
            // Uploads auto check-ins first, then auto check-outs, then the location event queue.
            SupabaseService(context, url, key, DeviceAuthenticator(context)).flushPendingEvents()
            if (LocalDataPurger.unsentCount(context) > 0) Result.retry() else Result.success()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Upload failed: ${e.message}")
            Result.retry()
        }
    }
}
