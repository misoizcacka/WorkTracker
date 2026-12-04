package app.koordinate.backgroundlocation

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.util.Log

/** One row of auto_checkouts (see AUTO_CHECKIN.md, "Automatic check-out"). */
data class AutoCheckOutRow(
    val sessionId: String,
    val payload: String,      // JSON text that gets signed and sent as-is
    val workerId: String,
    val assignmentId: String,
    val endTime: String,
    val status: Int
)

/**
 * Automatic check-outs in the NATIVE SQLite file (databases/workhourstracker.db), next to
 * auto_checkins. Never the app's expo-sqlite file. Rows are never deleted here.
 */
class AutoCheckOutDb(private val context: Context) {

    companion object {
        private const val TAG = "AutoCheckOutDb"
        private const val DATABASE_NAME = "workhourstracker.db"

        const val STATUS_QUEUED = 0
        const val STATUS_ENDED = 1
        const val STATUS_REJECTED = 2
        const val STATUS_ALREADY_ENDED = 3

        const val INSERT_OK = 1
        const val INSERT_EXISTS = 0
        const val INSERT_FAILED = -1

        private const val CREATE_AUTO_CHECKOUTS_SQL = """
            CREATE TABLE IF NOT EXISTS auto_checkouts (
                session_id TEXT PRIMARY KEY NOT NULL,
                payload TEXT NOT NULL,
                worker_id TEXT NOT NULL,
                assignment_id TEXT NOT NULL,
                end_time TEXT NOT NULL,
                status INTEGER NOT NULL DEFAULT 0,
                app_seen_status INTEGER,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
        """

        private const val ROW_COLUMNS = "session_id, payload, worker_id, assignment_id, end_time, status"
    }

    private fun open(): SQLiteDatabase {
        val file = context.getDatabasePath(DATABASE_NAME)
        file.parentFile?.let { if (!it.exists()) it.mkdirs() }
        val db = SQLiteDatabase.openOrCreateDatabase(file.absolutePath, null)
        // PRAGMA must go through rawQuery (execSQL rejects statements that return rows).
        db.rawQuery("PRAGMA journal_mode=WAL;", null).use { it.moveToFirst() }
        db.rawQuery("PRAGMA busy_timeout=5000;", null).use { it.moveToFirst() }
        db.execSQL(CREATE_AUTO_CHECKOUTS_SQL)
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

    private fun Cursor.toRow() = AutoCheckOutRow(
        sessionId = getString(0), payload = getString(1), workerId = getString(2),
        assignmentId = getString(3), endTime = getString(4), status = getInt(5)
    )

    /** INSERT_OK, INSERT_EXISTS (a row for this session already exists; it is kept) or INSERT_FAILED. */
    fun insert(row: AutoCheckOutRow): Int = write(INSERT_FAILED) { db ->
        val now = AutoCheckInDb.isoUtc(System.currentTimeMillis())
        val id = db.insertWithOnConflict("auto_checkouts", null, ContentValues().apply {
            put("session_id", row.sessionId)
            put("payload", row.payload)
            put("worker_id", row.workerId)
            put("assignment_id", row.assignmentId)
            put("end_time", row.endTime)
            put("status", row.status)
            putNull("app_seen_status")
            put("created_at", now)
            put("updated_at", now)
        }, SQLiteDatabase.CONFLICT_IGNORE)
        if (id == -1L) INSERT_EXISTS else INSERT_OK
    }

    fun queued(limit: Int = 50): List<AutoCheckOutRow> = withDb(emptyList()) { db ->
        db.rawQuery(
            "SELECT $ROW_COLUMNS FROM auto_checkouts WHERE status = ? ORDER BY created_at ASC LIMIT ?",
            arrayOf(STATUS_QUEUED.toString(), limit.toString())
        ).use { c -> buildList { while (c.moveToNext()) add(c.toRow()) } }
    }

    fun hasQueued(): Boolean = withDb(false) { db ->
        db.rawQuery("SELECT 1 FROM auto_checkouts WHERE status = ? LIMIT 1", arrayOf(STATUS_QUEUED.toString()))
            .use { it.moveToFirst() }
    }

    /** Moves a queued row to [status]. Returns true if the row was still queued. */
    fun setStatusFromQueued(sessionId: String, status: Int): Boolean = write(false) { db ->
        db.update("auto_checkouts", ContentValues().apply {
            put("status", status)
            put("updated_at", AutoCheckInDb.isoUtc(System.currentTimeMillis()))
        }, "session_id = ? AND status = ?", arrayOf(sessionId, STATUS_QUEUED.toString())) > 0
    }

    /** Rows whose current status the app hasn't acknowledged yet. */
    fun unseen(): List<AutoCheckOutRow> = withDb(emptyList()) { db ->
        db.rawQuery(
            "SELECT $ROW_COLUMNS FROM auto_checkouts WHERE app_seen_status IS NULL OR app_seen_status != status ORDER BY created_at ASC",
            null
        ).use { c -> buildList { while (c.moveToNext()) add(c.toRow()) } }
    }

    /** Marks each (sessionId, status) as seen by the app, if the row still has that status. */
    fun ack(items: List<Pair<String, Int>>) = write(Unit) { db ->
        for ((sessionId, status) in items) {
            db.update("auto_checkouts", ContentValues().apply { put("app_seen_status", status) },
                "session_id = ? AND status = ?", arrayOf(sessionId, status.toString()))
        }
        Unit
    }
}
