package app.koordinate.backgroundlocation

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** A check-in started on the phone that still has to reach (or was refused by) the server. */
data class PendingAutoCheckIn(
    val id: String,          // work session ID
    val payload: String,     // JSON text that gets signed and sent as-is
    val assignmentId: String,
    val localDate: String,
    val status: Int
)

/**
 * Auto check-in rows in the app's SQLite file (the one expo-sqlite opens), so the app sees them.
 *  - local_work_sessions: the same table the app uses, so the app shows the worker as checked in,
 *    even offline. Rows are written with synced = 0.
 *  - pending_auto_checkins: the upload queue. The app's own session sync skips sessions that are
 *    still queued here, so auto check-ins always reach the server through
 *    start_work_session_from_device and its checks.
 * The app creates both tables too (src/db/database.ts); the schemas must match.
 */
class AutoCheckInDb(private val context: Context) {

    companion object {
        private const val TAG = "AutoCheckInDb"
        private const val DATABASE_NAME = "workhourstracker.db"

        const val STATUS_PENDING = 0
        const val STATUS_SYNCED = 1
        const val STATUS_REJECTED = 2
        const val STATUS_ALREADY_CHECKED_IN = 3

        private const val CREATE_PENDING_SQL = """
            CREATE TABLE IF NOT EXISTS pending_auto_checkins (
                id TEXT PRIMARY KEY NOT NULL,
                payload TEXT NOT NULL,
                assignment_id TEXT NOT NULL,
                local_date TEXT NOT NULL,
                status INTEGER DEFAULT 0 NOT NULL,
                created_at TEXT NOT NULL
            );
        """

        // Same columns as CREATE_LOCAL_WORK_SESSIONS_TABLE_SQL in src/db/database.ts
        private const val CREATE_SESSIONS_SQL = """
            CREATE TABLE IF NOT EXISTS local_work_sessions (
                id TEXT PRIMARY KEY NOT NULL,
                created_at TEXT NOT NULL,
                company_id TEXT NOT NULL,
                worker_id TEXT NOT NULL,
                assignment_id TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT,
                total_break_minutes INTEGER DEFAULT 0 NOT NULL,
                correction_minutes INTEGER DEFAULT 0 NOT NULL,
                assigned_date TEXT,
                sort_key TEXT,
                ref_id TEXT,
                ref_type TEXT,
                synced INTEGER DEFAULT 0 NOT NULL
            );
        """

        fun isoUtc(timeMs: Long): String {
            val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            f.timeZone = TimeZone.getTimeZone("UTC")
            return f.format(Date(timeMs))
        }
    }

    private fun open(): SQLiteDatabase {
        // The app's file: expo-sqlite keeps it in filesDir/SQLite/ (its defaultDatabaseDirectory),
        // not in Android's databases/ folder that getDatabasePath() points to.
        val file = File(File(context.filesDir.canonicalPath, "SQLite"), DATABASE_NAME)
        file.parentFile?.let { if (!it.exists()) it.mkdirs() }
        val db = SQLiteDatabase.openOrCreateDatabase(file.absolutePath, null)
        // Same journal mode as expo-sqlite on the JS side (PRAGMA must go through rawQuery).
        db.rawQuery("PRAGMA journal_mode=WAL;", null).use { it.moveToFirst() }
        db.execSQL(CREATE_PENDING_SQL)
        db.execSQL(CREATE_SESSIONS_SQL)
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

    /** Writes the local session and the upload row in one transaction. */
    fun insertCheckIn(
        sessionId: String,
        payload: String,
        companyId: String,
        workerId: String,
        assignment: AutoCheckInAssignment,
        startTimeMs: Long
    ): Boolean = withDb(false) { db ->
        val now = isoUtc(System.currentTimeMillis())
        db.beginTransaction()
        try {
            db.insertOrThrow("pending_auto_checkins", null, ContentValues().apply {
                put("id", sessionId)
                put("payload", payload)
                put("assignment_id", assignment.id)
                put("local_date", assignment.assignedDate)
                put("status", STATUS_PENDING)
                put("created_at", now)
            })
            db.insertOrThrow("local_work_sessions", null, ContentValues().apply {
                put("id", sessionId)
                put("created_at", now)
                put("company_id", companyId)
                put("worker_id", workerId)
                put("assignment_id", assignment.id)
                put("start_time", isoUtc(startTimeMs))
                putNull("end_time")
                put("total_break_minutes", 0)
                put("correction_minutes", 0)
                put("assigned_date", assignment.assignedDate)
                put("sort_key", assignment.sortKey)
                put("ref_id", assignment.refId)
                put("ref_type", assignment.refType)
                put("synced", 0)
            })
            db.setTransactionSuccessful()
            true
        } finally {
            db.endTransaction()
        }
    }

    /** Assignments that already had a session (manual or auto) or an auto attempt on this day. */
    fun assignmentIdsUsedOn(workerId: String, localDate: String, assignmentIds: List<String>): Set<String> =
        withDb(emptySet()) { db ->
            if (assignmentIds.isEmpty()) return@withDb emptySet()
            val placeholders = assignmentIds.joinToString(",") { "?" }
            val used = mutableSetOf<String>()
            db.rawQuery(
                "SELECT DISTINCT assignment_id FROM local_work_sessions WHERE worker_id = ? AND assignment_id IN ($placeholders)",
                arrayOf(workerId, *assignmentIds.toTypedArray())
            ).use { c -> while (c.moveToNext()) used.add(c.getString(0)) }
            db.rawQuery(
                "SELECT DISTINCT assignment_id FROM pending_auto_checkins WHERE local_date = ? AND assignment_id IN ($placeholders)",
                arrayOf(localDate, *assignmentIds.toTypedArray())
            ).use { c -> while (c.moveToNext()) used.add(c.getString(0)) }
            used
        }

    /**
     * True if the worker is already checked in as far as this phone knows: an open session that
     * hasn't reached the server yet (any day), or any open session started today (manual check-ins
     * are mirrored here by the app). Older synced open rows are ignored, they can be left over
     * from a shift a manager ended while the app was closed.
     */
    fun hasOpenSession(workerId: String, startOfTodayUtc: String): Boolean = withDb(false) { db ->
        db.rawQuery(
            """
            SELECT 1 FROM local_work_sessions
            WHERE worker_id = ? AND (end_time IS NULL OR end_time = '')
              AND (synced = 0 OR substr(start_time, 1, 19) >= substr(?, 1, 19))
            LIMIT 1
            """.trimIndent(),
            arrayOf(workerId, startOfTodayUtc)
        ).use { it.moveToFirst() }
    }

    fun pending(limit: Int = 20): List<PendingAutoCheckIn> = withDb(emptyList()) { db ->
        val rows = mutableListOf<PendingAutoCheckIn>()
        db.rawQuery(
            "SELECT id, payload, assignment_id, local_date, status FROM pending_auto_checkins WHERE status = ? ORDER BY created_at ASC LIMIT ?",
            arrayOf(STATUS_PENDING.toString(), limit.toString())
        ).use { c ->
            while (c.moveToNext()) {
                rows.add(PendingAutoCheckIn(c.getString(0), c.getString(1), c.getString(2), c.getString(3), c.getInt(4)))
            }
        }
        rows
    }

    fun hasPending(): Boolean = withDb(false) { db ->
        db.rawQuery("SELECT 1 FROM pending_auto_checkins WHERE status = ? LIMIT 1", arrayOf(STATUS_PENDING.toString()))
            .use { it.moveToFirst() }
    }

    /**
     * The server stored the session. If it is still open and unchanged locally, it is in sync now.
     * If the app already ended it offline, leave synced = 0 so the app uploads the end time.
     */
    fun markSynced(sessionId: String) = withDb(Unit) { db ->
        db.update("pending_auto_checkins", ContentValues().apply { put("status", STATUS_SYNCED) }, "id = ?", arrayOf(sessionId))
        db.update(
            "local_work_sessions",
            ContentValues().apply { put("synced", 1) },
            "id = ? AND (end_time IS NULL OR end_time = '')",
            arrayOf(sessionId)
        )
        Unit
    }

    /** The server refused the check-in. Remove the local session so the app doesn't upload it either. */
    fun markRejected(sessionId: String) = withDb(Unit) { db ->
        db.update("pending_auto_checkins", ContentValues().apply { put("status", STATUS_REJECTED) }, "id = ?", arrayOf(sessionId))
        db.delete("local_work_sessions", "id = ?", arrayOf(sessionId))
        Unit
    }

    /** The worker was already checked in (button, manager, another phone). Drop our copy. */
    fun markAlreadyCheckedIn(sessionId: String) = withDb(Unit) { db ->
        db.update("pending_auto_checkins", ContentValues().apply { put("status", STATUS_ALREADY_CHECKED_IN) }, "id = ?", arrayOf(sessionId))
        db.delete("local_work_sessions", "id = ?", arrayOf(sessionId))
        Unit
    }
}
