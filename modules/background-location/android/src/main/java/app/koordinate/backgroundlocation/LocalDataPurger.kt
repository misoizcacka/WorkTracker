package app.koordinate.backgroundlocation

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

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
}
