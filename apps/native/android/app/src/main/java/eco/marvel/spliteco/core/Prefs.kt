package eco.marvel.spliteco.core

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.edit
import eco.marvel.spliteco.Standing
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Small things kept on this phone. */
object Prefs {
    private var store: SharedPreferences? = null
    fun open(c: Context) {
        store = c.getSharedPreferences("spliteco", Context.MODE_PRIVATE)
        appearance = store?.getString("appearance", null) ?: "system"
        currencyState = store?.getString("currency", null)
    }
    private var currencyState by mutableStateOf<String?>(null)
    var currency: String? get() = currencyState; set(v) { currencyState = v; store?.edit { putString("currency", v) } }
    var appearance by mutableStateOf("system"); private set
    fun appear(v: String) { appearance = v; store?.edit { putString("appearance", v) } }
    var org: String? get() = store?.getString("org", null); set(v) { store?.edit { putString("org", v) } }
    /** Kept while the browser is open: Android may drop the app from memory meanwhile. */
    var verifier: String? get() = store?.getString("verifier", null); set(v) { store?.edit { putString("verifier", v) } }

    /** Push: this phone's address as the server has it, whether you switched it off here, and whether you were asked. */
    var pushToken: String? get() = store?.getString("pushToken", null); set(v) { store?.edit { putString("pushToken", v) } }
    var pushOff: Boolean get() = store?.getBoolean("pushOff", false) ?: false; set(v) { store?.edit { putBoolean("pushOff", v) } }
    var pushAsked: Boolean get() = store?.getBoolean("pushAsked", false) ?: false; set(v) { store?.edit { putBoolean("pushAsked", v) } }

    /** What the home-screen widget shows; null is signed out. */
    var standing: Standing?
        get() = store?.getString("standing", null)?.let { runCatching { json.decodeFromString<Standing>(it) }.getOrNull() }
        set(v) { store?.edit { putString("standing", v?.let { json.encodeToString(it) }) } }

    /** The session, sealed with a key that never leaves the phone's keystore. */
    var token: String?
        get() = runCatching {
            val (iv, sealed) = store!!.getString("token", null)!!.split(".").map { Base64.decode(it, Base64.NO_WRAP) }
            String(Cipher.getInstance(AES).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv)) }.doFinal(sealed))
        }.getOrNull()
        set(v) {
            if (v == null) { store?.edit { remove("token") }; return }
            val c = Cipher.getInstance(AES).apply { init(Cipher.ENCRYPT_MODE, key()) }
            val text = listOf(c.iv, c.doFinal(v.toByteArray())).joinToString(".") { Base64.encodeToString(it, Base64.NO_WRAP) }
            store?.edit { putString("token", text) }
        }
    private const val AES = "AES/GCM/NoPadding"
    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("session", null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("session", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
}
