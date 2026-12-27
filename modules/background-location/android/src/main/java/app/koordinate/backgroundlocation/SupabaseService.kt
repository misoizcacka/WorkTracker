package app.koordinate.backgroundlocation

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

import java.util.concurrent.TimeUnit

class SupabaseService(
    private val context: Context,
    private val supabaseUrl: String,
    private val supabasePublishableKey: String,
    private val deviceAuthenticator: DeviceAuthenticator
) {

    private val client = sharedClient
    private val locationDbHelper = LocationDbHelper(context)
    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaTypeOrNull()

    private fun isOnline(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
               caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
               caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    /**
     * Outcome of a single upload attempt. Only SUCCESS and REJECTED change the row's status.
     * RETRYABLE leaves the row queued (synced = 0) so a later flush tries again.
     */
    enum class PushResult { SUCCESS, RETRYABLE, REJECTED }

    companion object {
        /** Row is stored on the server. */
        const val SYNC_STATUS_SYNCED = 1

        /**
         * The server permanently rejected the row (bad payload, HMAC mismatch, too old).
         * It is kept on the device for diagnosis and recovery but never retried, so it
         * can't block the queue.
         */
        const val SYNC_STATUS_REJECTED = 2

        /**
         * HTTP codes PostgREST returns for errors that a retry won't fix (RAISE EXCEPTION,
         * invalid input, conflicts). Everything else (401/403/404/408/429/5xx, network
         * errors) is treated as temporary.
         */
        private val PERMANENT_HTTP_CODES = setOf(400, 409, 422)

        /** One client (connection pool, dispatcher threads) for every SupabaseService instance. */
        private val sharedClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                // Upper bound for the whole call, so a check-in in the service or worker never hangs.
                .callTimeout(20, TimeUnit.SECONDS)
                .build()
        }

        /**
         * Held for a whole flushPendingEvents() (auto check-ins, auto check-outs, location events),
         * so two flushes never send the same rows at once. The immediate send of a new event only
         * runs if it can take this lock; otherwise the running flush picks the row up.
         */
        val flushMutex = Mutex()

        /** Sent/rejected rows older than this are deleted after every flush (as purgeLocalData(7)). */
        private const val PURGE_AFTER_FLUSH_DAYS = 7
    }

    private suspend fun pushEvent(
        id: String,
        timestamp: Long,
        type: String,
        assignmentId: String,
        workerId: String,
        companyId: String,
        latitude: Double,
        longitude: Double,
        notes: String?
    ): PushResult = withContext(Dispatchers.IO) {
        val deviceToken = deviceAuthenticator.deviceToken
        if (deviceToken == null) {
            Log.e("SupabaseService", "pushEvent: no device token in EncryptedSharedPrefs. Event $id stays queued for retry.")
            return@withContext PushResult.RETRYABLE
        }

        val dateFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        dateFormat.timeZone = TimeZone.getTimeZone("UTC")

        // Build the payload as a canonical JSON string — must match exactly what the DB will HMAC
        val payloadJson = JSONObject().apply {
            put("id", id)
            put("created_at", dateFormat.format(Date(timestamp)))
            put("company_id", companyId)
            put("worker_id", workerId)
            put("assignment_id", assignmentId)
            put("type", type)
            put("latitude", latitude)
            put("longitude", longitude)
            if (notes != null) put("notes", notes)
        }.toString()

        val result = postSigned("insert_location_event", payloadJson, deviceToken, "Event $id ($type)").result
        when (result) {
            PushResult.SUCCESS -> locationDbHelper.updateLocationEventSyncedStatus(id, SYNC_STATUS_SYNCED)
            PushResult.REJECTED -> locationDbHelper.updateLocationEventSyncedStatus(id, SYNC_STATUS_REJECTED)
            PushResult.RETRYABLE -> Unit
        }
        return@withContext result
    }

    /** Outcome of a signed RPC plus the response body (the function's return value on success). */
    data class SignedResponse(val result: PushResult, val body: String? = null)

    /**
     * Calls a device-signed RPC (insert_location_event, start_work_session_from_device).
     * No user token is needed: the payload is signed with the device secret and the server checks it.
     */
    suspend fun callSignedRpc(function: String, payloadJson: String): SignedResponse = withContext(Dispatchers.IO) {
        val deviceToken = deviceAuthenticator.deviceToken
        if (deviceToken == null) {
            Log.e("SupabaseService", "$function: no device token. Stays queued for retry.")
            return@withContext SignedResponse(PushResult.RETRYABLE)
        }
        if (!isOnline()) return@withContext SignedResponse(PushResult.RETRYABLE)
        postSigned(function, payloadJson, deviceToken, function)
    }

    /** Signs [payloadJson] with the device secret and posts it to /rpc/[function]. */
    private fun postSigned(function: String, payloadJson: String, deviceToken: String, label: String): SignedResponse {
        val hmac = deviceAuthenticator.computeHmac(payloadJson)
        if (hmac.isBlank()) {
            // Secret unavailable (e.g. keystore not ready). Keep it for a later retry.
            Log.e("SupabaseService", "HMAC computation failed for $label. Stays queued for retry.")
            return SignedResponse(PushResult.RETRYABLE)
        }

        val body = JSONObject().apply {
            put("p_payload", payloadJson)
            put("p_device_token", deviceToken)
            put("p_hmac", hmac)
        }.toString().toRequestBody(JSON_MEDIA)

        val request = Request.Builder()
            .url("$supabaseUrl/rest/v1/rpc/$function")
            .header("apikey", supabasePublishableKey)
            .header("Content-Type", "application/json")
            .post(body)
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                when {
                    response.isSuccessful -> {
                        Log.d("SupabaseService", "$label sent. Code: ${response.code}")
                        SignedResponse(PushResult.SUCCESS, response.body?.string())
                    }
                    response.code in PERMANENT_HTTP_CODES -> {
                        Log.e("SupabaseService", "$label rejected permanently. Code: ${response.code}")
                        SignedResponse(PushResult.REJECTED)
                    }
                    else -> {
                        Log.w("SupabaseService", "$label failed temporarily. Code: ${response.code}. Stays queued for retry.")
                        SignedResponse(PushResult.RETRYABLE)
                    }
                }
            }
        } catch (e: Exception) {
            // Network-level failure (no connectivity, timeout, DNS). Keep it queued.
            Log.e("SupabaseService", "Network error sending $label: ${e.message}. Stays queued for retry.")
            SignedResponse(PushResult.RETRYABLE)
        }
    }

    suspend fun sendLocationEvent(
        id: String,
        timestamp: Long,
        type: String,
        assignmentId: String,
        workerId: String,
        companyId: String,
        latitude: Double,
        longitude: Double,
        notes: String?
    ): Boolean = withContext(Dispatchers.IO) {
        val inserted = locationDbHelper.insertLocationEvent(
            id, timestamp, companyId, type, assignmentId, workerId, latitude, longitude, notes, synced = 0
        )
        if (!inserted) return@withContext false
        pushNowOrLeaveQueued(id, timestamp, type, assignmentId, workerId, companyId, latitude, longitude, notes)
    }

    /**
     * Immediate upload of a row that was just inserted. Offline, or while a flush runs (it reads
     * the queue until empty, so it sends this row too), the row stays queued. Any case that leaves
     * it queued schedules the background upload worker.
     */
    private suspend fun pushNowOrLeaveQueued(
        id: String,
        timestamp: Long,
        type: String,
        assignmentId: String,
        workerId: String,
        companyId: String,
        latitude: Double,
        longitude: Double,
        notes: String?
    ): Boolean {
        if (!isOnline()) {
            Log.d("SupabaseService", "Offline — event $id ($type) queued in SQLite, will sync on reconnect.")
            AutoCheckInUploadWorker.enqueue(context)
            return false
        }
        if (!flushMutex.tryLock()) {
            Log.d("SupabaseService", "Flush running - event $id ($type) stays queued for it.")
            AutoCheckInUploadWorker.enqueue(context)
            return false
        }
        val result = try {
            pushEvent(id, timestamp, type, assignmentId, workerId, companyId, latitude, longitude, notes)
        } finally {
            flushMutex.unlock()
        }
        if (result == PushResult.RETRYABLE) AutoCheckInUploadWorker.enqueue(context)
        return result == PushResult.SUCCESS
    }

    /**
     * Uploads everything queued natively, all under [flushMutex]: auto check-ins first, then auto
     * check-outs, then location events (oldest first, batches of 50, until the queue is drained).
     * Afterwards sent/rejected rows older than 7 days are deleted (LocalDataPurger.purge(7)).
     *
     * - SUCCESS: row marked synced.
     * - REJECTED (permanent 4xx): row moved to SYNC_STATUS_REJECTED so it doesn't block the queue.
     * - RETRYABLE (network error, 5xx, auth/token not available): the flush stops and the row
     *   stays queued. The same condition would hit every following row, and continuing would
     *   re-read the same rows forever. The background upload worker is scheduled.
     */
    suspend fun flushPendingEvents(): Int = withContext(Dispatchers.IO) {
        flushMutex.withLock { flushLocked() }
    }

    private suspend fun flushLocked(): Int {
        if (!isOnline()) {
            val unsent = try { LocalDataPurger.unsentCount(context) } catch (e: Exception) { 1 }
            if (unsent > 0) AutoCheckInUploadWorker.enqueue(context)
            return 0
        }
        // Auto check-ins first: the session has to exist on the server before the app syncs its
        // end time, and it is the most important row in the queue.
        try {
            AutoCheckInManager.flushPending(context, this@SupabaseService)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("SupabaseService", "flushPendingEvents: auto check-in upload failed: ${e.message}")
        }
        // Then automatic check-outs (after the check-ins, so their sessions exist on the server).
        try {
            AutoCheckOutManager.flushPending(context, this@SupabaseService)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w("SupabaseService", "flushPendingEvents: auto check-out upload failed: ${e.message}")
        }
        var totalFlushed = 0
        var totalRejected = 0
        flush@ while (true) {
            val pending = locationDbHelper.getUnsyncedEvents(limit = 50)
            if (pending.isEmpty()) break
            Log.d("SupabaseService", "flushPendingEvents: flushing batch of ${pending.size} events.")
            for (event in pending) {
                val result = pushEvent(
                    id = event.id,
                    timestamp = event.timestamp,
                    type = event.type,
                    assignmentId = event.assignmentId,
                    workerId = event.workerId,
                    companyId = event.companyId,
                    latitude = event.latitude,
                    longitude = event.longitude,
                    notes = event.notes
                )
                when (result) {
                    PushResult.SUCCESS -> totalFlushed++
                    PushResult.REJECTED -> totalRejected++
                    PushResult.RETRYABLE -> {
                        Log.w("SupabaseService", "flushPendingEvents: temporary failure, stopping. Remaining events stay queued.")
                        AutoCheckInUploadWorker.enqueue(context)
                        break@flush
                    }
                }
            }
        }
        Log.d("SupabaseService", "flushPendingEvents: flushed $totalFlushed, rejected $totalRejected.")
        try {
            LocalDataPurger.purge(context, PURGE_AFTER_FLUSH_DAYS)
        } catch (e: Exception) {
            Log.w("SupabaseService", "flushPendingEvents: purge failed: ${e.message}")
        }
        return totalFlushed
    }

    suspend fun sendGeofenceTransitionEvent(
        id: String,
        timestamp: Long,
        type: String,
        assignmentId: String,
        workerId: String,
        companyId: String,
        latitude: Double,
        longitude: Double,
        mockLocation: Boolean = false
    ): Boolean = withContext(Dispatchers.IO) {
        val notes = "Geofence Transition: $type" + if (mockLocation) " | ${Constants.MOCK_LOCATION_TAG}" else ""
        val inserted = locationDbHelper.insertLocationEvent(
            id, timestamp, companyId, type, assignmentId, workerId, latitude, longitude, notes, synced = 0
        )
        if (!inserted) return@withContext false
        pushNowOrLeaveQueued(id, timestamp, type, assignmentId, workerId, companyId, latitude, longitude, notes)
    }
}
