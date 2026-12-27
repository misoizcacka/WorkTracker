package app.koordinate.backgroundlocation

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.*

class LocationDbHelper(private val context: Context) {

    private val DATABASE_NAME = "workhourstracker.db"
    private val TABLE_NAME = "local_location_events"

    // Column names
    private val COLUMN_ID = "id"
    private val COLUMN_TIMESTAMP = "timestamp"
    private val COLUMN_COMPANY_ID = "company_id"
    private val COLUMN_TYPE = "type"
    private val COLUMN_ASSIGNMENT_ID = "assignment_id"
    private val COLUMN_WORKER_ID = "worker_id"
    private val COLUMN_LATITUDE = "latitude"
    private val COLUMN_LONGITUDE = "longitude"
    private val COLUMN_NOTES = "notes"
    private val COLUMN_SYNCED = "synced"
    private val TRANSITION_EVENT_TYPES = setOf("enter_geofence", "exit_geofence")

    private fun getDatabaseFile(): File {
        return context.getDatabasePath(DATABASE_NAME)
    }

    private fun openOrCreateAndPrepareDatabase(): SQLiteDatabase {
        val databaseFile = getDatabaseFile()
        val parentDir = databaseFile.parentFile
        if (parentDir != null && !parentDir.exists()) {
            val created = parentDir.mkdirs()
            if (created) {
                Log.d("LocationDbHelper", "Created database directory: ${parentDir.absolutePath}")
            } else {
                Log.e("LocationDbHelper", "Failed to create database directory: ${parentDir.absolutePath}")
            }
        }

        val db = SQLiteDatabase.openOrCreateDatabase(databaseFile.absolutePath, null)
        // Native-only file (expo-sqlite never opens it). AutoCheckInDb uses the same file, so wait
        // for its locks instead of failing with SQLITE_BUSY.
        // PRAGMA must go through rawQuery — execSQL rejects it with "Queries can be
        // performed using query or rawQuery methods only" (SQLITE_OK code 0).
        db.rawQuery("PRAGMA journal_mode=WAL;", null).use { it.moveToFirst() }
        db.rawQuery("PRAGMA busy_timeout=5000;", null).use { it.moveToFirst() }
        
        // Ensure table exists
        if (!tableExists(db, TABLE_NAME)) {
            db.execSQL(CREATE_LOCAL_LOCATION_EVENTS_TABLE_SQL)
            Log.d("LocationDbHelper", "Table $TABLE_NAME created.")
        } else if (!columnExists(db, TABLE_NAME, COLUMN_COMPANY_ID)) {
            rebuildLocationEventsTable(db, hasCompanyColumn = false)
            Log.d("LocationDbHelper", "Rebuilt $TABLE_NAME with $COLUMN_COMPANY_ID, unsent legacy rows kept.")
        } else if (!columnIsNotNull(db, TABLE_NAME, COLUMN_COMPANY_ID)) {
            rebuildLocationEventsTable(db, hasCompanyColumn = true)
            Log.d("LocationDbHelper", "Rebuilt $TABLE_NAME to require $COLUMN_COMPANY_ID.")
        }
        return db
    }

    fun insertLocationEvent(
        id: String,
        timestamp: Long, // Use long for Unix timestamp
        companyId: String,
        type: String,
        assignmentId: String,
        workerId: String,
        latitude: Double,
        longitude: Double,
        notes: String?,
        synced: Int // 0 for not synced
    ): Boolean {
        var db: SQLiteDatabase? = null
        try {
            db = openOrCreateAndPrepareDatabase()

            if (shouldSkipTransitionInsert(db, assignmentId, type)) {
                Log.d("LocationDbHelper", "Skipping duplicate transition $type for assignment $assignmentId")
                return false
            }
            
            val values = ContentValues().apply {
                put(COLUMN_ID, id)
                // Format as UTC — SimpleDateFormat defaults to device local timezone if not set,
                // which would store e.g. "13:36Z" for a Berlin device when the real UTC is "11:36Z".
                val tsFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
                tsFormat.timeZone = TimeZone.getTimeZone("UTC")
                put(COLUMN_TIMESTAMP, tsFormat.format(Date(timestamp)))
                put(COLUMN_COMPANY_ID, companyId)
                put(COLUMN_TYPE, type)
                put(COLUMN_ASSIGNMENT_ID, assignmentId)
                put(COLUMN_WORKER_ID, workerId)
                put(COLUMN_LATITUDE, latitude)
                put(COLUMN_LONGITUDE, longitude)
                put(COLUMN_NOTES, notes)
                put(COLUMN_SYNCED, synced)
            }
            val result = db.insertWithOnConflict(TABLE_NAME, null, values, SQLiteDatabase.CONFLICT_IGNORE)
            if (result != -1L) {
                Log.d("LocationDbHelper", "Location event inserted successfully: $id")
                return true
            } else {
                Log.d("LocationDbHelper", "Location event already present or ignored: $id")
                return false
            }
        } catch (e: Exception) {
            Log.e("LocationDbHelper", "Error inserting location event: ${e.message}", e)
            return false
        } finally {
            db?.close()
        }
    }

    data class UnsyncedEvent(
        val id: String,
        val timestamp: Long,
        val companyId: String,
        val type: String,
        val assignmentId: String,
        val workerId: String,
        val latitude: Double,
        val longitude: Double,
        val notes: String?
    )

    fun getUnsyncedEvents(limit: Int = 50): List<UnsyncedEvent> {
        var db: SQLiteDatabase? = null
        val events = mutableListOf<UnsyncedEvent>()
        try {
            db = openOrCreateAndPrepareDatabase()
            val cursor = db.rawQuery(
                "SELECT * FROM $TABLE_NAME WHERE $COLUMN_SYNCED = 0 ORDER BY $COLUMN_TIMESTAMP ASC LIMIT ?",
                arrayOf(limit.toString())
            )
            val dateFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            // Timestamps are stored as UTC — must parse with UTC or non-UTC devices will
            // produce wrong epoch milliseconds and send events with incorrect created_at.
            dateFormat.timeZone = TimeZone.getTimeZone("UTC")
            while (cursor.moveToNext()) {
                try {
                    val tsStr = cursor.getString(cursor.getColumnIndexOrThrow(COLUMN_TIMESTAMP))
                    val tsMs = dateFormat.parse(tsStr)?.time ?: System.currentTimeMillis()
                    events.add(UnsyncedEvent(
                        id = cursor.getString(cursor.getColumnIndexOrThrow(COLUMN_ID)),
                        timestamp = tsMs,
                        companyId = cursor.getString(cursor.getColumnIndexOrThrow(COLUMN_COMPANY_ID)),
                        type = cursor.getString(cursor.getColumnIndexOrThrow(COLUMN_TYPE)),
                        assignmentId = cursor.getString(cursor.getColumnIndexOrThrow(COLUMN_ASSIGNMENT_ID)),
                        workerId = cursor.getString(cursor.getColumnIndexOrThrow(COLUMN_WORKER_ID)),
                        latitude = cursor.getDouble(cursor.getColumnIndexOrThrow(COLUMN_LATITUDE)),
                        longitude = cursor.getDouble(cursor.getColumnIndexOrThrow(COLUMN_LONGITUDE)),
                        notes = cursor.getString(cursor.getColumnIndexOrThrow(COLUMN_NOTES))
                    ))
                } catch (e: Exception) {
                    Log.w("LocationDbHelper", "Skipping malformed unsynced row: ${e.message}")
                }
            }
            cursor.close()
        } catch (e: Exception) {
            Log.e("LocationDbHelper", "Error reading unsynced events: ${e.message}", e)
        } finally {
            db?.close()
        }
        return events
    }

    fun updateLocationEventSyncedStatus(id: String, syncedStatus: Int) {
        var db: SQLiteDatabase? = null
        try {
            db = openOrCreateAndPrepareDatabase()
            
            val values = ContentValues().apply {
                put(COLUMN_SYNCED, syncedStatus)
            }
            val rowsAffected = db.update(TABLE_NAME, values, "$COLUMN_ID = ?", arrayOf(id))
            if (rowsAffected > 0) {
                Log.d("LocationDbHelper", "Location event $id synced status updated to $syncedStatus")
            } else {
                Log.w("LocationDbHelper", "Failed to update synced status for location event $id. Event not found or no change.")
            }
        } catch (e: Exception) {
            Log.e("LocationDbHelper", "Error updating synced status for location event $id: ${e.message}", e)
        } finally {
            db?.close()
        }
    }

    private fun tableExists(db: SQLiteDatabase, tableName: String): Boolean {
        val cursor = db.rawQuery("SELECT DISTINCT tbl_name FROM sqlite_master WHERE tbl_name = '$tableName'", null)
        val exists = cursor.count > 0
        cursor.close()
        return exists
    }

    private fun columnExists(db: SQLiteDatabase, tableName: String, columnName: String): Boolean {
        val cursor = db.rawQuery("PRAGMA table_info($tableName)", null)
        val nameColumnIndex = cursor.getColumnIndex("name")
        while (cursor.moveToNext()) {
            if (nameColumnIndex >= 0 && cursor.getString(nameColumnIndex) == columnName) {
                cursor.close()
                return true
            }
        }
        cursor.close()
        return false
    }

    private fun columnIsNotNull(db: SQLiteDatabase, tableName: String, columnName: String): Boolean {
        val cursor = db.rawQuery("PRAGMA table_info($tableName)", null)
        val nameColumnIndex = cursor.getColumnIndex("name")
        val notNullColumnIndex = cursor.getColumnIndex("notnull")
        while (cursor.moveToNext()) {
            if (nameColumnIndex >= 0 && cursor.getString(nameColumnIndex) == columnName) {
                val isNotNull = notNullColumnIndex >= 0 && cursor.getInt(notNullColumnIndex) == 1
                cursor.close()
                return isNotNull
            }
        }
        cursor.close()
        return false
    }

    /**
     * Recreates the table with company_id NOT NULL. Rows that already have a company are copied.
     * Unsent rows without one (older builds had no column, or left it empty) are copied with the
     * company of the tracked session, or "" if none is known: they still upload (or get rejected
     * and kept) instead of being lost. Sent rows without a company are dropped.
     */
    private fun rebuildLocationEventsTable(db: SQLiteDatabase, hasCompanyColumn: Boolean) {
        val fallbackCompany = context.getSharedPreferences(Constants.SHARED_PREFS_NAME, Context.MODE_PRIVATE)
            .getString(Constants.KEY_COMPANY_ID, null) ?: ""
        db.beginTransaction()
        try {
            db.execSQL("ALTER TABLE $TABLE_NAME RENAME TO ${TABLE_NAME}_legacy")
            db.execSQL(CREATE_LOCAL_LOCATION_EVENTS_TABLE_SQL)
            try {
                if (hasCompanyColumn) {
                    db.execSQL(
                        """
                        INSERT OR IGNORE INTO $TABLE_NAME (id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, synced)
                        SELECT id, timestamp, COALESCE(company_id, ?), type, assignment_id, worker_id, latitude, longitude, notes, synced
                        FROM ${TABLE_NAME}_legacy
                        WHERE company_id IS NOT NULL OR synced = 0
                        """.trimIndent(),
                        arrayOf<Any>(fallbackCompany)
                    )
                } else {
                    db.execSQL(
                        """
                        INSERT OR IGNORE INTO $TABLE_NAME (id, timestamp, company_id, type, assignment_id, worker_id, latitude, longitude, notes, synced)
                        SELECT id, timestamp, ?, type, assignment_id, worker_id, latitude, longitude, notes, synced
                        FROM ${TABLE_NAME}_legacy
                        WHERE synced = 0
                        """.trimIndent(),
                        arrayOf<Any>(fallbackCompany)
                    )
                }
            } catch (e: Exception) {
                // Legacy table without the expected columns: nothing can be copied.
                Log.e("LocationDbHelper", "Could not copy legacy rows: ${e.message}")
            }
            db.execSQL("DROP TABLE ${TABLE_NAME}_legacy")
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    private fun shouldSkipTransitionInsert(db: SQLiteDatabase, assignmentId: String, type: String): Boolean {
        if (!TRANSITION_EVENT_TYPES.contains(type)) {
            return false
        }

        // Only look at transitions within the last 10 minutes (production value).
        val windowMs = 10 * 60 * 1000L
        val cutoffTime = Date(System.currentTimeMillis() - windowMs)
        val cutoffFmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        cutoffFmt.timeZone = TimeZone.getTimeZone("UTC")
        val cutoffIso = cutoffFmt.format(cutoffTime)

        val cursor = db.rawQuery(
            """
            SELECT $COLUMN_TYPE
            FROM $TABLE_NAME
            WHERE $COLUMN_ASSIGNMENT_ID = ?
              AND $COLUMN_TYPE IN (?, ?)
              AND $COLUMN_TIMESTAMP >= ?
            ORDER BY $COLUMN_TIMESTAMP DESC
            LIMIT 1
            """.trimIndent(),
            arrayOf(assignmentId, "enter_geofence", "exit_geofence", cutoffIso)
        )

        try {
            if (!cursor.moveToFirst()) {
                return false
            }
            val typeColumnIndex = cursor.getColumnIndex(COLUMN_TYPE)
            if (typeColumnIndex < 0) {
                return false
            }
            val lastTransitionType = cursor.getString(typeColumnIndex)
            return lastTransitionType == type
        } finally {
            cursor.close()
        }
    }

    // Re-using the SQL statement for local_location_events table creation from database.ts
    private val CREATE_LOCAL_LOCATION_EVENTS_TABLE_SQL = """
        CREATE TABLE IF NOT EXISTS local_location_events (
            id TEXT PRIMARY KEY NOT NULL,
            timestamp TEXT NOT NULL,
            company_id TEXT NOT NULL,
            type TEXT NOT NULL,
            assignment_id TEXT NOT NULL,
            worker_id TEXT NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            notes TEXT,
            synced INTEGER DEFAULT 0 NOT NULL
        );
    """.trimIndent()
}
