package app.koordinate.backgroundlocation

import android.content.Context
import com.google.gson.Gson

/** The last site of one day's assignment list. Automatic check-out watches this one. */
data class AutoCheckOutSite(
    val assignedDate: String = "", // yyyy-MM-dd, the worker's local day
    val assignmentId: String = "",
    val siteKey: String = "",
    val latitude: Double = 0.0,
    val longitude: Double = 0.0,
    val radius: Float = 0f,
    val name: String? = null
)

/**
 * Sent by JS in setAutoCheckOutConfig(). Every field has a default so Gson uses the no-arg
 * constructor and `{ "enabled": false }` parses. deviceToken/deviceSecret only travel in; they are
 * saved with DeviceAuthenticator and stored here as "".
 */
data class AutoCheckOutConfig(
    val enabled: Boolean = false,
    val workerId: String = "",
    val supabaseUrl: String = "",
    val supabaseKey: String = "",
    val deviceToken: String = "",
    val deviceSecret: String = "",
    val lastSites: List<AutoCheckOutSite> = emptyList()
)

/**
 * Exit detection state of the tracked session (see "Detecting left the last site" in
 * AUTO_CHECKIN.md). [sessionId] and [sessionLocalDate] are set when a new session id starts
 * tracking and survive restarts and stop(); the rest is cleared at every end of tracking.
 */
data class AutoCheckOutState(
    val sessionId: String = "",
    val sessionLocalDate: String = "",
    val targetAssignmentId: String = "",   // the lastSites entry arrived/candidate refer to
    val arrived: Boolean = false,
    val leftAt: Long = 0L,                 // fix time (ms) of the first clearly-outside fix
    val outsideFixes: Int = 0,             // 0 = no exit candidate
    val lastLatitude: Double = 0.0,        // latest clearly-outside fix
    val lastLongitude: Double = 0.0,
    val lastAccuracy: Float = 0f,
    val lastFixTime: Long = 0L,            // newest fix evaluated, so a repeated fix isn't counted twice
    val done: Boolean = false              // confirmed (or a row already exists): stop evaluating
) {
    val hasCandidate: Boolean get() = outsideFixes > 0

    fun clearedEvaluation() = AutoCheckOutState(sessionId = sessionId, sessionLocalDate = sessionLocalDate)
}

/**
 * Automatic check-out settings and state. Own SharedPreferences file because stop() clears the
 * tracking prefs at every check-out. Read-modify-write of the state happens under [lock].
 */
object AutoCheckOutStore {
    private const val PREFS = "koordinate_auto_checkout"
    private const val KEY_CONFIG = "config_json"
    private const val KEY_STATE = "state_json"

    /** Guards the state: location fixes (main thread), stop() and the confirmation (IO). */
    val lock = Any()

    private val gson = Gson()

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun config(context: Context): AutoCheckOutConfig? {
        val json = prefs(context).getString(KEY_CONFIG, null) ?: return null
        return try { gson.fromJson(json, AutoCheckOutConfig::class.java) } catch (e: Exception) { null }
    }

    /** Saves the config without the device credentials (store those with DeviceAuthenticator). */
    fun save(context: Context, config: AutoCheckOutConfig) {
        prefs(context).edit()
            .putString(KEY_CONFIG, gson.toJson(config.copy(deviceToken = "", deviceSecret = "")))
            .apply()
    }

    /**
     * Switch off. URL/key of the previous config stay so queued check-outs can still upload;
     * everything that acts on the config checks enabled first.
     */
    fun disable(context: Context) {
        val previous = config(context) ?: AutoCheckOutConfig()
        save(context, previous.copy(enabled = false, lastSites = emptyList()))
    }

    /** Call under [lock]. */
    fun state(context: Context): AutoCheckOutState? {
        val json = prefs(context).getString(KEY_STATE, null) ?: return null
        return try { gson.fromJson(json, AutoCheckOutState::class.java) } catch (e: Exception) { null }
    }

    /** Call under [lock]. */
    fun saveState(context: Context, state: AutoCheckOutState) {
        prefs(context).edit().putString(KEY_STATE, gson.toJson(state)).apply()
    }

    /** Sign-out: removes the config and the exit detection state. */
    fun clearAll(context: Context) {
        synchronized(lock) {
            prefs(context).edit().clear().commit()
        }
    }
}
