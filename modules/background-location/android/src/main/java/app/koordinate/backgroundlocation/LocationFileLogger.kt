package app.koordinate.backgroundlocation

import android.content.Context
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.*

/**
 * File-based logger for location tracking diagnostics.
 * Saves logs to device storage so they can be reviewed after a test session,
 * even when the phone isn't connected to a computer.
 * 
 * Logs are limited to 5MB and automatically rotate to prevent filling storage.
 */
object LocationFileLogger {
    private const val LOG_FILE_NAME = "location_tracking.log"
    private const val OLD_LOG_FILE_NAME = "location_tracking_old.log"
    private const val MAX_LOG_SIZE_BYTES = 5 * 1024 * 1024  // 5MB max
    // Neither file keeps entries much older than this (checked at most once per hour, on write).
    private const val MAX_LOG_AGE_MS = 7L * 24 * 60 * 60 * 1000
    private const val AGE_CHECK_INTERVAL_MS = 60L * 60 * 1000
    private var lastAgeCheckMs = 0L
    private val dateFormat = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US)

    // Numbers with 4+ decimals are coordinates in these logs (distances and accuracy are whole meters).
    // Round them to 2 decimals (~1 km) so the log files don't record a worker's precise movements (GDPR).
    // Accepts ',' too: String.format without a locale writes "48,137154" on German/Swedish phones.
    private val preciseNumber = Regex("""-?\d{1,3}[.,]\d{4,}""")

    internal fun redact(message: String): String =
        preciseNumber.replace(message) { m ->
            m.value.replace(',', '.').toDoubleOrNull()?.let { String.format(Locale.US, "%.2f", it) } ?: m.value
        }
    
    /**
     * Log a message to both logcat and file. Synchronized: called from the service, receivers and
     * coroutines at once, and SimpleDateFormat and appendText aren't thread-safe.
     */
    @Synchronized
    fun log(context: Context, tag: String, level: String, rawMessage: String) {
        val message = redact(rawMessage)
        // Also log to logcat based on level
        when (level) {
            "D" -> Log.d(tag, message)
            "I" -> Log.i(tag, message)
            "W" -> Log.w(tag, message)
            "E" -> Log.e(tag, message)
            else -> Log.d(tag, message)
        }
        
        // Write to file
        try {
            val logFile = getLogFile(context)
            val timestamp = dateFormat.format(Date())
            val logLine = "[$timestamp] $level/$tag: $message\n"
            
            // Check file size, rotate if too big
            if (logFile.exists() && logFile.length() > MAX_LOG_SIZE_BYTES) {
                rotate(context, logFile)
            }
            enforceAgeLimit(context, logFile)
            
            logFile.appendText(logLine)
        } catch (e: Exception) {
            Log.e("LocationFileLogger", "Failed to write log: ${e.message}")
        }
    }

    private fun rotate(context: Context, logFile: File) {
        val backupFile = File(context.filesDir, OLD_LOG_FILE_NAME)
        if (backupFile.exists()) {
            backupFile.delete()
        }
        logFile.renameTo(backupFile)
    }

    /**
     * Age limit, at most once per hour: deletes the rotated file if it was last written more than
     * 7 days ago, and rotates the current file if its first entry is more than 7 days old.
     */
    private fun enforceAgeLimit(context: Context, logFile: File) {
        val now = System.currentTimeMillis()
        if (now - lastAgeCheckMs < AGE_CHECK_INTERVAL_MS) return
        lastAgeCheckMs = now
        val backupFile = getOldLogFile(context)
        if (backupFile.exists() && now - backupFile.lastModified() > MAX_LOG_AGE_MS) {
            backupFile.delete()
        }
        if (logFile.exists() && logFile.length() > 0) {
            val createdMs = firstEntryTime(logFile) ?: logFile.lastModified()
            if (now - createdMs > MAX_LOG_AGE_MS) rotate(context, logFile)
        }
    }

    /** Time of the first line ("[yyyy-MM-dd HH:mm:ss.SSS] ..."), or null if it can't be read. */
    private fun firstEntryTime(logFile: File): Long? = try {
        val first = logFile.bufferedReader().use { it.readLine() }
        if (first != null && first.startsWith("[") && first.length > 24) {
            dateFormat.parse(first.substring(1, 24))?.time
        } else null
    } catch (e: Exception) {
        null
    }
    
    /**
     * Convenience methods for different log levels
     */
    fun d(context: Context, tag: String, message: String) = log(context, tag, "D", message)
    fun i(context: Context, tag: String, message: String) = log(context, tag, "I", message)
    fun w(context: Context, tag: String, message: String) = log(context, tag, "W", message)
    fun e(context: Context, tag: String, message: String) = log(context, tag, "E", message)
    
    /**
     * Get the current log file path
     */
    fun getLogFile(context: Context): File {
        return File(context.filesDir, LOG_FILE_NAME)
    }
    
    /**
     * Get the backup/old log file path
     */
    fun getOldLogFile(context: Context): File {
        return File(context.filesDir, OLD_LOG_FILE_NAME)
    }
    
    /**
     * Read all logs as a string (current + old if exists)
     */
    fun getLogsAsString(context: Context): String {
        return try {
            val currentLogs = getLogFile(context).let { if (it.exists()) it.readText() else "" }
            val oldLogs = getOldLogFile(context).let { if (it.exists()) it.readText() else "" }
            
            if (oldLogs.isNotEmpty() && currentLogs.isNotEmpty()) {
                "=== OLDER LOGS (Rotated) ===\n$oldLogs\n\n=== CURRENT LOGS ===\n$currentLogs"
            } else if (currentLogs.isNotEmpty()) {
                currentLogs
            } else if (oldLogs.isNotEmpty()) {
                oldLogs
            } else {
                "No logs available"
            }
        } catch (e: Exception) {
            "Failed to read logs: ${e.message}"
        }
    }
    
    /**
     * Get recent logs (last N lines)
     */
    fun getRecentLogs(context: Context, lines: Int = 100): String {
        return try {
            val allLogs = getLogsAsString(context)
            val logLines = allLogs.split("\n")
            logLines.takeLast(lines).joinToString("\n")
        } catch (e: Exception) {
            "Failed to read logs: ${e.message}"
        }
    }
    
    /**
     * Clear all logs
     */
    fun clearLogs(context: Context) {
        try {
            getLogFile(context).delete()
            getOldLogFile(context).delete()
            log(context, "LocationFileLogger", "I", "Logs cleared")
        } catch (e: Exception) {
            Log.e("LocationFileLogger", "Failed to clear logs: ${e.message}")
        }
    }

    /** Deletes the current and the rotated log file without writing a new line (sign-out). */
    @Synchronized
    fun deleteAllLogs(context: Context) {
        try {
            getLogFile(context).delete()
            getOldLogFile(context).delete()
        } catch (e: Exception) {
            Log.e("LocationFileLogger", "Failed to delete logs: ${e.message}")
        }
    }
    
    /**
     * Get log statistics
     */
    fun getLogStats(context: Context): Map<String, Any> {
        return try {
            val currentFile = getLogFile(context)
            val oldFile = getOldLogFile(context)
            
            val currentSize = if (currentFile.exists()) currentFile.length() else 0L
            val oldSize = if (oldFile.exists()) oldFile.length() else 0L
            val totalSize = currentSize + oldSize
            
            val currentLines = if (currentFile.exists()) {
                currentFile.readText().split("\n").size
            } else 0
            
            mapOf(
                "current_size_bytes" to currentSize,
                "old_size_bytes" to oldSize,
                "total_size_bytes" to totalSize,
                "current_size_mb" to String.format(Locale.US, "%.2f", currentSize / 1024.0 / 1024.0),
                "total_size_mb" to String.format(Locale.US, "%.2f", totalSize / 1024.0 / 1024.0),
                "line_count" to currentLines,
                "max_size_mb" to String.format(Locale.US, "%.2f", MAX_LOG_SIZE_BYTES / 1024.0 / 1024.0)
            )
        } catch (e: Exception) {
            mapOf("error" to e.message.toString())
        }
    }
}
