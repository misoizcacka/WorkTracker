package app.koordinate.backgroundlocation

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys
import java.security.InvalidKeyException
import java.security.NoSuchAlgorithmException
import java.util.UUID
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class DeviceAuthenticator(private val context: Context) {

    // Null if the Keystore or EncryptedSharedPreferences can't be opened (broken keystore after a
    // backup restore, OEM bugs). Callers then see "no credentials" instead of crashing.
    private val sharedPreferences: SharedPreferences? by lazy {
        try {
            EncryptedSharedPreferences.create(
                PREFS_NAME,
                MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC),
                context,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            Log.e(TAG, "Could not open encrypted device credentials: ${e.message}", e)
            null
        }
    }

    companion object {
        private const val PREFS_NAME = "secret_device_prefs"
        private const val KEY_DEVICE_TOKEN = "device_token"
        private const val KEY_DEVICE_SECRET = "device_secret"
        private const val HMAC_ALGORITHM = "HmacSHA256"
        private const val TAG = "DeviceAuthenticator"
    }

    // Public properties to get the stored values. They are now nullable.
    val deviceToken: String?
        get() = try { sharedPreferences?.getString(KEY_DEVICE_TOKEN, null) } catch (e: Exception) { null }

    private val deviceSecret: String?
        get() = try { sharedPreferences?.getString(KEY_DEVICE_SECRET, null) } catch (e: Exception) { null }

    /**
     * Stores the device credentials securely.
     * This should be called from the module with credentials obtained from the backend.
     */
    fun storeCredentials(token: String, secret: String) {
        val prefs = sharedPreferences
        if (prefs == null) {
            Log.e(TAG, "Encrypted storage unavailable, device credentials not stored.")
            return
        }
        prefs.edit()
            .putString(KEY_DEVICE_TOKEN, token)
            .putString(KEY_DEVICE_SECRET, secret)
            .apply()
        Log.d(TAG, "Stored provided device credentials.")
    }

    /** Removes the stored device credentials (sign-out). Never throws. */
    fun clear() {
        try {
            val prefs = sharedPreferences
            if (prefs != null) {
                prefs.edit().clear().commit()
            } else {
                // Couldn't be opened: drop the file so nothing undecryptable is left behind.
                context.deleteSharedPreferences(PREFS_NAME)
            }
            Log.d(TAG, "Device credentials cleared.")
        } catch (e: Exception) {
            Log.e(TAG, "Could not clear device credentials: ${e.message}")
        }
    }

    /**
     * Computes the HMAC-SHA256 signature of the given data using the device secret.
     * @param data The data to sign.
     * @return The Base64 encoded HMAC signature, or an empty string if the secret is not available.
     */
    fun computeHmac(data: String): String {
        val secret = deviceSecret
        if (secret == null) {
            Log.e(TAG, "Cannot compute HMAC: Device secret is not available.")
            return ""
        }
        try {
            val secretKeySpec = SecretKeySpec(secret.toByteArray(Charsets.UTF_8), HMAC_ALGORITHM)
            val mac = Mac.getInstance(HMAC_ALGORITHM)
            mac.init(secretKeySpec)
            val hmacBytes = mac.doFinal(data.toByteArray(Charsets.UTF_8))
            return hmacBytes.toHex()
        } catch (e: NoSuchAlgorithmException) {
            Log.e(TAG, "HMAC Algorithm not found: $HMAC_ALGORITHM", e)
        } catch (e: InvalidKeyException) {
            Log.e(TAG, "Invalid HMAC key", e)
        } catch (e: Exception) {
            Log.e(TAG, "Error computing HMAC: ${e.message}", e)
        }
        return ""
    }
}

// Extension function to convert ByteArray to a hex string
fun ByteArray.toHex(): String = joinToString(separator = "") { eachByte -> "%02x".format(eachByte) }
