package app.koordinate.backgroundlocation

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import com.google.android.gms.location.LocationServices
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.coroutines.resume

/**
 * Deletes local location data that already reached the server, so the phone does not keep a
 * location history the server deleted long ago.
 *
 * - local_location_events: rows that were synced or rejected (synced <> 0)
 * - auto_checkins / auto_checkouts: rows that are no longer queued and the app already imported
 * - used_sites: earlier days
 *
 * Unsent events and queued auto check-ins/outs are always kept so they still upload.
 * olderThanDays = 0 deletes all sent rows and also the stored auto check-in sites while the
 * feature is off (used at sign-out).
 */
object LocalDataPurger {
    private const val TAG = "LocalDataPurger"
    private const val DATABASE_NAME = "workhourstracker.db"
    private const val DAY_MS = 24L * 60 * 60 * 1000

    fun purge(context: Context, olderThanDays: Int): Int {
        val days = olderThanDays.coerceAtLeast(0)
        val cutoffMs = if (days == 0) System.currentTimeMillis() + DAY_MS else System.currentTimeMillis() - days * DAY_MS
        val cutoffIso = AutoCheckInDb.isoUtc(cutoffMs)
        val cutoffDate = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(minOf(cutoffMs, System.currentTimeMillis())))

        var deleted = 0
        val file = context.getDatabasePath(DATABASE_NAME)
        if (file.exists()) {
            var db: SQLiteDatabase? = null
            try {
                db = SQLiteDatabase.openDatabase(file.absolutePath, null, SQLiteDatabase.OPEN_READWRITE)
                db.rawQuery("PRAGMA busy_timeout=5000;", null).use { it.moveToFirst() }
                if (tableExists(db, "local_location_events")) {
                    deleted += db.delete("local_location_events", "synced <> 0 AND timestamp < ?", arrayOf(cutoffIso))
                }
                if (tableExists(db, "auto_checkins")) {
                    deleted += db.delete(
                        "auto_checkins",
                        "status <> ? AND app_seen_status IS NOT NULL AND created_at < ?",
                        arrayOf(AutoCheckInDb.STATUS_QUEUED.toString(), cutoffIso)
                    )
                }
                if (tableExists(db, "auto_checkouts")) {
                    deleted += db.delete(
                        "auto_checkouts",
                        "status <> ? AND app_seen_status IS NOT NULL AND created_at < ?",
                        arrayOf(AutoCheckOutDb.STATUS_QUEUED.toString(), cutoffIso)
                    )
                }
                if (tableExists(db, "used_sites")) {
                    deleted += db.delete("used_sites", "local_date < ?", arrayOf(cutoffDate))
                }
            } catch (e: Exception) {
                Log.e(TAG, "Purge failed: ${e.message}")
            } finally {
                db?.close()
            }
        }

        if (days == 0 && !AutoCheckInStore.isEnabled(context)) {
            AutoCheckInStore.clearConfig(context)
        }
        return deleted
    }

    private fun tableExists(db: SQLiteDatabase, name: String): Boolean =
        db.rawQuery("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", arrayOf(name)).use { it.moveToFirst() }

    /**
     * Rows the server has neither accepted nor permanently rejected yet, across all native queues:
     * location events (synced = 0), auto check-ins and auto check-outs (status queued).
     * Throws if the database can't be read, so a caller never mistakes an error for "all sent".
     */
    fun unsentCount(context: Context): Int {
        val file = context.getDatabasePath(DATABASE_NAME)
        if (!file.exists()) return 0
        var db: SQLiteDatabase? = null
        return try {
            db = SQLiteDatabase.openDatabase(file.absolutePath, null, SQLiteDatabase.OPEN_READWRITE)
            db.rawQuery("PRAGMA busy_timeout=5000;", null).use { it.moveToFirst() }
            var count = 0
            if (tableExists(db, "local_location_events")) {
                count += countRows(db, "SELECT COUNT(*) FROM local_location_events WHERE synced = 0", null)
            }
            if (tableExists(db, "auto_checkins")) {
                count += countRows(db, "SELECT COUNT(*) FROM auto_checkins WHERE status = ?", arrayOf(AutoCheckInDb.STATUS_QUEUED.toString()))
            }
            if (tableExists(db, "auto_checkouts")) {
                count += countRows(db, "SELECT COUNT(*) FROM auto_checkouts WHERE status = ?", arrayOf(AutoCheckOutDb.STATUS_QUEUED.toString()))
            }
            count
        } catch (e: Exception) {
            Log.e(TAG, "Unsent count failed: ${e.message}")
            throw e
        } finally {
            db?.close()
        }
    }

    private fun countRows(db: SQLiteDatabase, sql: String, args: Array<String>?): Int =
        db.rawQuery(sql, args).use { if (it.moveToFirst()) it.getInt(0) else 0 }

    /**
     * Sign-out (JS calls it only after getUnsentCount() returned 0). Stops session tracking and
     * auto check-in, removes all geofences, cancels this module's WorkManager work and alarms,
     * deletes every row of the native database, clears the auto check-in/out configs and stores,
     * the tracking prefs and the device credentials, and deletes the log files.
     * Each step runs on its own and never throws, so it also works when parts are already empty.
     */
    suspend fun signOutCleanup(context: Context) {
        val ctx = context.applicationContext
        // Auto check-in/out off first: stop() re-arms auto check-in and records visited sites from
        // its config, so with the config gone it registers nothing and writes no rows.
        step("auto check-in off") {
            AutoCheckInStore.disable(ctx)
            AutoCheckInStore.clearConfig(ctx)
        }
        step("auto check-out off") { AutoCheckOutStore.clearAll(ctx) }

        // Session tracking: stops the service, clears the tracking prefs, removes all geofences
        // (session and auto check-in share one PendingIntent). Waits for the removal, max 5 s.
        step("stop tracking") {
            withTimeoutOrNull(5_000L) {
                suspendCancellableCoroutine<Unit> { cont ->
                    TrackingStarter.stop(ctx) { if (cont.isActive) cont.resume(Unit) }
                }
            }
        }
        step("remove geofences") {
            LocationServices.getGeofencingClient(ctx).removeGeofences(TrackingStarter.geofencePendingIntent(ctx))
        }

        step("cancel work") {
            BackgroundLocationManager.stopPeriodicUpdates(ctx)
            SessionStateWorker.cancel(ctx)
            AutoCheckInUploadWorker.cancel(ctx)
        }
        step("cancel alarms") {
            LocationAlarmScheduler.cancelAlarms(ctx)
            ForceCheckAlarmScheduler.cancelAlarm(ctx)
            // Restart alarm set by PeriodicLocationTrackingService.onTaskRemoved (request code 1).
            val restart = PendingIntent.getService(
                ctx, 1, Intent(ctx, PeriodicLocationTrackingService::class.java),
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (restart != null) {
                (ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager)?.cancel(restart)
                restart.cancel()
            }
        }

        // Let the service finish onDestroy (it cancels alarms and logs), max 2 s.
        step("wait for service") {
            withTimeoutOrNull(2_000L) {
                while (PeriodicLocationTrackingService.isRunning.get()) delay(100L)
            }
        }

        // Rows: under the flush and upload locks, so no upload is writing statuses meanwhile.
        step("delete rows") {
            SupabaseService.flushMutex.withLock {
                AutoCheckInManager.uploadMutex.withLock { deleteAllRows(ctx) }
            }
        }

        step("clear stores") {
            AutoCheckInStore.clearAll(ctx)
            AutoCheckOutStore.clearAll(ctx)
            ctx.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE).edit().clear().commit()
        }
        step("clear credentials") { DeviceAuthenticator(ctx).clear() }
        step("delete logs") { LocationFileLogger.deleteAllLogs(ctx) }
        Log.d(TAG, "Sign-out cleanup done.")
    }

    private suspend fun step(name: String, block: suspend () -> Unit) {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "Sign-out cleanup, $name failed: ${e.message}")
        }
    }

    /**
     * Sign-out: deletes every row of the native database (location events, auto check-ins, auto
     * check-outs, used sites), then compacts the file so deleted rows don't linger in free pages
     * or the WAL. Never throws.
     */
    fun deleteAllRows(context: Context): Int {
        val file = context.getDatabasePath(DATABASE_NAME)
        if (!file.exists()) return 0
        var deleted = 0
        var db: SQLiteDatabase? = null
        try {
            db = SQLiteDatabase.openDatabase(file.absolutePath, null, SQLiteDatabase.OPEN_READWRITE)
            db.rawQuery("PRAGMA busy_timeout=5000;", null).use { it.moveToFirst() }
            for (table in listOf("local_location_events", "auto_checkins", "auto_checkouts", "used_sites")) {
                if (tableExists(db, table)) deleted += db.delete(table, "1", null)
            }
            try {
                db.rawQuery("PRAGMA wal_checkpoint(TRUNCATE);", null).use { it.moveToFirst() }
                db.execSQL("VACUUM")
            } catch (e: Exception) {
                Log.w(TAG, "Compaction after delete failed: ${e.message}")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Delete all failed: ${e.message}")
        } finally {
            db?.close()
        }
        return deleted
    }
}
