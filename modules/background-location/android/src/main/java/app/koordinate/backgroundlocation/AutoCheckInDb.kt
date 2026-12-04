package app.koordinate.backgroundlocation

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** One row of auto_checkins (see AUTO_CHECKIN.md). */
data class AutoCheckInRow(
    val id: String,          // work session ID
    val payload: String,     // JSON text that gets signed and sent as-is
    val workerId: String,
    val companyId: String,
    val assignmentId: String,
    val siteKey: String,
    val localDate: String,
    val startTime: String,
    val assignedDate: String,
    val sortKey: String,
    val refId: String,
    val refType: String,
    val status: Int,
    val ended: Int
)

/**
 * Auto check-in rows in the NATIVE SQLite file (databases/workhourstracker.db, the file
 * LocationDbHelper uses). Never the app's expo-sqlite file: expo-sqlite bundles its own SQLite
 * library, and two libraries on one file can corrupt it. The app reads the rows through
 * getAutoCheckIns(). Rows are never deleted here.
 *
 * used_sites remembers the sites where a session was started today (manual or auto), so an
 * arrival after a check-out on site doesn't check the worker in again.
 */
class AutoCheckInDb(private val context: Context) {

    companion object {
        private const val TAG = "AutoCheckInDb"
        private const val DATABASE_NAME = "workhourstracker.db"

        const val STATUS_QUEUED = 0
        const val STATUS_CREATED = 1
        const val STATUS_REJECTED = 2
        const val STATUS_ALREADY_CHECKED_IN = 3
        const val STATUS_OPEN_SESSION_EARLIER = 4
        const val STATUS_CANCELLED = 5

        private const val CREATE_AUTO_CHECKINS_SQL = """
            CREATE TABLE IF NOT EXISTS auto_checkins (
                id TEXT PRIMARY KEY NOT NULL,
                payload TEXT NOT NULL,
                worker_id TEXT NOT NULL,
                company_id TEXT NOT NULL,
                assignment_id TEXT NOT NULL,
                site_key TEXT NOT NULL,
                local_date TEXT NOT NULL,
                start_time TEXT NOT NULL,
                assigned_date TEXT NOT NULL,
                sort_key TEXT NOT NULL,
                ref_id TEXT NOT NULL,
                ref_type TEXT NOT NULL,
                status INTEGER NOT NULL DEFAULT 0,
                ended INTEGER NOT NULL DEFAULT 0,
                app_seen_status INTEGER,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
        """

        private const val CREATE_USED_SITES_SQL = """
            CREATE TABLE IF NOT EXISTS used_sites (
                site_key TEXT NOT NULL,
                local_date TEXT NOT NULL,
                PRIMARY KEY (site_key, local_date)
            );
        """

        private const val ROW_COLUMNS =
            "id, payload, worker_id, company_id, assignment_id, site_key, local_date, start_time, " +
                "assigned_date, sort_key, ref_id, ref_type, status, ended"

        fun isoUtc(timeMs: Long): String {
            val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            f.timeZone = TimeZone.getTimeZone("UTC")
            return f.format(Date(timeMs))
        }

        fun localDate(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
    }

    private fun open(): SQLiteDatabase {
        val file = context.getDatabasePath(DATABASE_NAME)
        file.parentFile?.let { if (!it.exists()) it.mkdirs() }
        val db = SQLiteDatabase.openOrCreateDatabase(file.absolutePath, null)
        // PRAGMA must go through rawQuery (execSQL rejects statements that return rows).
        db.rawQuery("PRAGMA journal_mode=WAL;", null).use { it.moveToFirst() }
        db.rawQuery("PRAGMA busy_timeout=5000;", null).use { it.moveToFirst() }
        db.execSQL(CREATE_AUTO_CHECKINS_SQL)
        db.execSQL(CREATE_USED_SITES_SQL)
        return db
    }

    private inline fun <T> withDb(default: T, block: (SQLiteDatabase) -> T): T {
        var db: SQLiteDatabase? = null
        return try {
            db = open()
            block(db)
        } catch (e: Exception) {
            Log.e(TAG, "Database error: ${e.message}", e)
            default
        } finally {
            db?.close()
        }
    }

    /** Runs [block] in a write transaction (BEGIN IMMEDIATE). */
    private inline fun <T> write(default: T, block: (SQLiteDatabase) -> T): T = withDb(default) { db ->
        db.beginTransactionNonExclusive()
        try {
            val result = block(db)
            db.setTransactionSuccessful()
            result
        } finally {
            db.endTransaction()
        }
    }

    private fun Cursor.toRow() = AutoCheckInRow(
        id = getString(0), payload = getString(1), workerId = getString(2), companyId = getString(3),
        assignmentId = getString(4), siteKey = getString(5), localDate = getString(6), startTime = getString(7),
        assignedDate = getString(8), sortKey = getString(9), refId = getString(10), refType = getString(11),
        status = getInt(12), ended = getInt(13)
    )

    fun insert(row: AutoCheckInRow): Boolean = write(false) { db ->
        val now = isoUtc(System.currentTimeMillis())
        db.insertOrThrow("auto_checkins", null, ContentValues().apply {
            put("id", row.id)
            put("payload", row.payload)
            put("worker_id", row.workerId)
            put("company_id", row.companyId)
            put("assignment_id", row.assignmentId)
            put("site_key", row.siteKey)
            put("local_date", row.localDate)
            put("start_time", row.startTime)
            put("assigned_date", row.assignedDate)
            put("sort_key", row.sortKey)
            put("ref_id", row.refId)
            put("ref_type", row.refType)
            put("status", row.status)
            put("ended", row.ended)
            putNull("app_seen_status")
            put("created_at", now)
            put("updated_at", now)
        })
        true
    }

    /** An auto check-in from today that is queued or on the server and still being worked. */
    fun hasOpenCheckIn(localDate: String): Boolean = withDb(false) { db ->
        db.rawQuery(
            "SELECT 1 FROM auto_checkins WHERE local_date = ? AND status IN (?, ?) AND ended = 0 LIMIT 1",
            arrayOf(localDate, STATUS_QUEUED.toString(), STATUS_CREATED.toString())
        ).use { it.moveToFirst() }
    }

    /** True if an auto check-in (any status) or any session start happened at this site on this day. */
    fun isSiteUsed(siteKey: String, localDate: String): Boolean = withDb(false) { db ->
        db.rawQuery(
            """
            SELECT 1 FROM auto_checkins WHERE site_key = ? AND local_date = ?
            UNION ALL
            SELECT 1 FROM used_sites WHERE site_key = ? AND local_date = ?
            LIMIT 1
            """.trimIndent(),
            arrayOf(siteKey, localDate, siteKey, localDate)
        ).use { it.moveToFirst() }
    }

    /** Records a session start at [siteKey] today. Older days are no longer needed and are dropped. */
    fun recordUsedSite(siteKey: String, localDate: String) = write(Unit) { db ->
        db.delete("used_sites", "local_date < ?", arrayOf(localDate))
        db.insertWithOnConflict("used_sites", null, ContentValues().apply {
            put("site_key", siteKey)
            put("local_date", localDate)
        }, SQLiteDatabase.CONFLICT_IGNORE)
        Unit
    }

    /** Native tracking for this session stopped. */
    fun markEnded(sessionId: String) = write(Unit) { db ->
        db.update("auto_checkins", ContentValues().apply {
            put("ended", 1)
            put("updated_at", isoUtc(System.currentTimeMillis()))
        }, "id = ? AND ended = 0", arrayOf(sessionId))
        Unit
    }

    fun queued(limit: Int = 50): List<AutoCheckInRow> = withDb(emptyList()) { db ->
        db.rawQuery(
            "SELECT $ROW_COLUMNS FROM auto_checkins WHERE status = ? ORDER BY created_at ASC LIMIT ?",
            arrayOf(STATUS_QUEUED.toString(), limit.toString())
        ).use { c -> buildList { while (c.moveToNext()) add(c.toRow()) } }
    }

    fun hasQueued(): Boolean = withDb(false) { db ->
        db.rawQuery("SELECT 1 FROM auto_checkins WHERE status = ? LIMIT 1", arrayOf(STATUS_QUEUED.toString()))
            .use { it.moveToFirst() }
    }

    /** Moves a queued row to [status]. Returns true if the row was still queued. */
    fun setStatusFromQueued(sessionId: String, status: Int): Boolean = write(false) { db ->
        db.update("auto_checkins", ContentValues().apply {
            put("status", status)
            put("updated_at", isoUtc(System.currentTimeMillis()))
        }, "id = ? AND status = ?", arrayOf(sessionId, STATUS_QUEUED.toString())) > 0
    }

    /** Rows whose current status the app hasn't acknowledged yet. */
    fun unseen(): List<AutoCheckInRow> = withDb(emptyList()) { db ->
        db.rawQuery(
            "SELECT $ROW_COLUMNS FROM auto_checkins WHERE app_seen_status IS NULL OR app_seen_status != status ORDER BY created_at ASC",
            null
        ).use { c -> buildList { while (c.moveToNext()) add(c.toRow()) } }
    }

    /** Marks each (id, status) as seen by the app, if the row still has that status. */
    fun ack(items: List<Pair<String, Int>>) = write(Unit) { db ->
        for ((id, status) in items) {
            db.update("auto_checkins", ContentValues().apply { put("app_seen_status", status) },
                "id = ? AND status = ?", arrayOf(id, status.toString()))
        }
        Unit
    }
}
