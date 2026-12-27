package app.koordinate.backgroundlocation

import android.content.Context
import com.google.gson.Gson

/** A work site the worker is assigned to in the coming days. One geofence per site. */
data class AutoCheckInSite(
    val key: String,          // "project:<uuid>" or "common_location:<uuid>"
    val latitude: Double,
    val longitude: Double,
    val radius: Float,
    val name: String?
)

/** One assignment of the worker. Native code picks today's assignment for the site it is at. */
data class AutoCheckInAssignment(
    val id: String,
    val siteKey: String,
    val assignedDate: String, // yyyy-MM-dd, the worker's local day
    val sortKey: String,
    val refId: String,
    val refType: String
)

/**
 * Sent by JS in startGeofenceMonitoring(). Every field has a default so Gson uses the no-arg
 * constructor and fields missing from the JSON get these defaults instead of null.
 * deviceToken/deviceSecret only travel in; they are saved with DeviceAuthenticator and stored here as "".
 */
data class AutoCheckInConfig(
    val workerId: String = "",
    val companyId: String = "",
    val supabaseUrl: String = "",
    val supabaseKey: String = "",
    val deviceToken: String = "",
    val deviceSecret: String = "",
    val sites: List<AutoCheckInSite> = emptyList(),
    val assignments: List<AutoCheckInAssignment> = emptyList(),
    val today: String = "",                               // the app's local date when it sent this
    val sitesWithSessionToday: List<String> = emptyList() // only valid while today == phone's date
)

/**
 * Auto check-in settings. Kept in their own SharedPreferences file because stop() clears the
 * tracking prefs at every check-out, and auto check-in has to survive that.
 */
object AutoCheckInStore {
    private const val PREFS = "koordinate_auto_checkin"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_CONFIG = "config_json"
    private const val KEY_REGISTERED_IDS = "registered_geofence_ids"
    private const val KEY_DISABLED_REASON = "disabled_reason"

    /** Geofence request IDs of auto check-in sites start with this, so the receiver can tell them apart. */
    const val GEOFENCE_ID_PREFIX = "auto:"

    private val gson = Gson()

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun isEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_ENABLED, false)

    fun config(context: Context): AutoCheckInConfig? {
        val json = prefs(context).getString(KEY_CONFIG, null) ?: return null
        val config = try { gson.fromJson(json, AutoCheckInConfig::class.java) } catch (e: Exception) { null } ?: return null
        // Older builds stored the device credentials here in plain text. Move them to encrypted
        // storage if it has none yet, then strip them.
        if (config.deviceToken.isNotEmpty() || config.deviceSecret.isNotEmpty()) {
            val authenticator = DeviceAuthenticator(context)
            if (authenticator.deviceToken == null && config.deviceToken.isNotEmpty() && config.deviceSecret.isNotEmpty()) {
                authenticator.storeCredentials(config.deviceToken, config.deviceSecret)
            }
            val stripped = config.copy(deviceToken = "", deviceSecret = "")
            prefs(context).edit().putString(KEY_CONFIG, gson.toJson(stripped)).apply()
            return stripped
        }
        return config
    }

    /**
     * Saves the config without the device credentials (store those with DeviceAuthenticator).
     * [enable] = false leaves the enabled flag as it is (used while disabledReason is set).
     */
    fun save(context: Context, config: AutoCheckInConfig, enable: Boolean = true) {
        prefs(context).edit()
            .apply { if (enable) putBoolean(KEY_ENABLED, true) }
            .putString(KEY_CONFIG, gson.toJson(config.copy(deviceToken = "", deviceSecret = "")))
            .apply()
    }

    /**
     * Switch off. The config (already without credentials) stays, so check-ins still queued can
     * upload; everything that acts on it checks isEnabled first. disabledReason is not touched.
     */
    fun disable(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_ENABLED, false)
            .apply()
    }

    /** Removes the stored sites and schedule (call only while auto check-in is off). */
    fun clearConfig(context: Context) {
        prefs(context).edit()
            .remove(KEY_CONFIG)
            .apply()
    }

    /** Sign-out: removes everything (enabled flag, config, registered IDs, disabled reason). */
    fun clearAll(context: Context) {
        prefs(context).edit().clear().commit()
    }

    /** Why native switched auto check-in off ("location" / "notifications"). Kept until the app clears it. */
    fun disabledReason(context: Context): String? = prefs(context).getString(KEY_DISABLED_REASON, null)

    fun setDisabledReason(context: Context, reason: String) {
        prefs(context).edit().putString(KEY_DISABLED_REASON, reason).apply()
    }

    fun clearDisabledReason(context: Context) {
        prefs(context).edit().remove(KEY_DISABLED_REASON).apply()
    }

    fun registeredGeofenceIds(context: Context): List<String> =
        prefs(context).getStringSet(KEY_REGISTERED_IDS, emptySet())?.toList() ?: emptyList()

    fun setRegisteredGeofenceIds(context: Context, ids: Collection<String>) {
        prefs(context).edit().putStringSet(KEY_REGISTERED_IDS, ids.toSet()).apply()
    }
}

/**
 * Tells the app (if it is running) that the auto check-in state changed, so an open screen shows
 * "checked in" right away. BackgroundLocationModule connects this to its "onAutoCheckIn" event.
 */
object AutoCheckInEvents {
    @Volatile var listener: ((sessionId: String, status: String) -> Unit)? = null

    fun emit(sessionId: String, status: String) {
        try {
            listener?.invoke(sessionId, status)
        } catch (e: Exception) {
            // The JS side may be shutting down; the app reloads the session on its next start anyway.
        }
    }
}

/**
 * Notification texts in the app's language. JS sends them with setLocalizedStrings() because
 * native code can't use i18next. {{name}} and {{time}} are filled in here.
 */
object LocalizedStrings {
    private const val PREFS = "koordinate_localized_strings"
    private const val KEY_JSON = "strings_json"

    private val defaults = mapOf(
        "workingAt" to "Working at {{name}}",
        "sessionActive" to "Work session active",
        "trackingActive" to "Location tracking is active.",
        "autoCheckedInTitle" to "Checked in automatically",
        "autoCheckedInBody" to "{{name}} at {{time}}",
        "autoCheckInFailedTitle" to "Automatic check-in not confirmed",
        "autoCheckInFailedBody" to "Please check in manually at {{name}}.",
        "autoCheckInChannel" to "Automatic check-in",
        "autoCheckInVerifying" to "Confirming your arrival at {{name}}",
        "autoCheckInOpenSessionTitle" to "You're still checked in",
        "autoCheckInOpenSessionBody" to "Your session from an earlier day is still open. Check out in the app first.",
        "autoCheckInDisabledTitle" to "Automatic check-in turned off",
        "autoCheckInDisabledBody" to "Koordinate no longer has the permissions it needs (location all the time and notifications). Turn it back on in your account.",
        "autoCheckedOutTitle" to "Checked out automatically",
        "autoCheckedOutBody" to "{{name}} at {{time}}",
        "autoCheckOutFailedTitle" to "Automatic check-out failed",
        "autoCheckOutFailedBody" to "Please check out in the app at {{name}}."
    )

    fun save(context: Context, json: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_JSON, json).apply()
    }

    fun get(context: Context, key: String, name: String? = null, time: String? = null): String {
        val stored: Map<String, Any?> = try {
            val json = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_JSON, null)
            if (json == null) emptyMap() else {
                @Suppress("UNCHECKED_CAST")
                Gson().fromJson(json, Map::class.java) as Map<String, Any?>
            }
        } catch (e: Exception) { emptyMap() }

        val template = (stored[key] as? String)?.takeIf { it.isNotBlank() } ?: defaults[key] ?: key
        return template
            .replace("{{name}}", name ?: "")
            .replace("{{time}}", time ?: "")
            .trim()
    }
}
