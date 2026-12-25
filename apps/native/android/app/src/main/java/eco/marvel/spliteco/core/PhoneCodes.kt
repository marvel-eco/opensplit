package eco.marvel.spliteco.core

import android.app.Activity
import android.content.Context
import android.net.Uri
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseException
import com.google.firebase.FirebaseNetworkException
import com.google.firebase.FirebaseOptions
import com.google.firebase.FirebaseTooManyRequestsException
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.PhoneAuthCredential
import com.google.firebase.auth.PhoneAuthOptions
import com.google.firebase.auth.PhoneAuthProvider
import eco.marvel.spliteco.BuildConfig
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.Serializable

/** What the server says about texted codes: the Firebase project it trusts, or null when they are off. */
@Serializable data class PhoneMethodsR(val sms: Sms? = null) { @Serializable data class Sms(val projectId: String, val apiKey: String, val appId: String? = null) }
/** A number signs its owner in, or has no account yet and needs a name. */
@Serializable data class PhoneSignInR(val status: String, val token: String? = null)

/**
 * Proves a phone number by a texted code. Firebase sends the text and checks
 * the code; all we keep is the token it hands back, which goes to our server
 * once. Without google-services.json in the build there are no texts.
 */
class PhoneCodes private constructor(private val auth: FirebaseAuth) {
    sealed interface Step {
        /** The text is on its way; type its code into [prove]. */
        data class Sent(val id: String) : Step
        /** Android read the text by itself, or knew the SIM: nothing to type. */
        data class Known(val proof: PhoneAuthCredential) : Step
    }

    /** Firebase stays silent when the same number is asked for again without this. */
    private var again: Pair<String, PhoneAuthProvider.ForceResendingToken>? = null

    /** Text a code to a number. Stays open after [Step.Sent], in case Android reads the text for you. */
    fun send(activity: Activity, e164: String): Flow<Step> = callbackFlow {
        auth.useAppLanguage()
        // Firebase may first check the app in a browser tab, which can be left without an answer.
        val patience = launch { delay(120_000); close(ApiError("timeout", "That took too long. Try again.", 0)) }
        PhoneAuthProvider.verifyPhoneNumber(PhoneAuthOptions.newBuilder(auth).setPhoneNumber(e164).setTimeout(60, TimeUnit.SECONDS).setActivity(activity)
            .apply { again?.let { (number, token) -> if (number == e164) setForceResendingToken(token) } }
            .setCallbacks(object : PhoneAuthProvider.OnVerificationStateChangedCallbacks() {
                override fun onCodeSent(id: String, token: PhoneAuthProvider.ForceResendingToken) { again = e164 to token; patience.cancel(); trySend(Step.Sent(id)) }
                override fun onVerificationCompleted(proof: PhoneAuthCredential) { trySend(Step.Known(proof)); close() }
                override fun onVerificationFailed(e: FirebaseException) { close(plain(e)) }
            }).build())
        awaitClose {}
    }

    suspend fun prove(id: String, code: String) = prove(PhoneAuthProvider.getCredential(id, code))
    /** The token that proves the number to our server. Firebase's own session ends here. */
    suspend fun prove(proof: PhoneAuthCredential): String = try {
        val user = auth.signInWithCredential(proof).await().user
        user?.getIdToken(false)?.await()?.token ?: throw ApiError("sms", "Couldn't check the code. Try again.", 0)
    } catch (e: Exception) { throw if (e is FirebaseException) plain(e) else e } finally { auth.signOut() }

    companion object {
        /** Null when this build and the server don't share a Firebase project. */
        fun of(context: Context, api: Api, sms: PhoneMethodsR.Sms): PhoneCodes? {
            // A "demo-" project is the stand-in beside the local API (apps/native/dev/local-sms.mjs), one port up from it.
            if (BuildConfig.DEBUG && sms.projectId.startsWith("demo-")) {
                val at = Uri.parse(api.base)
                val app = FirebaseApp.getApps(context).find { it.name == LOCAL }
                    ?: FirebaseApp.initializeApp(context, FirebaseOptions.Builder().setProjectId(sms.projectId).setApiKey(sms.apiKey).setApplicationId(sms.appId ?: "1:1:android:1").build(), LOCAL)
                        .also { FirebaseAuth.getInstance(it).useEmulator(at.host!!, at.port + 1) }
                return PhoneCodes(FirebaseAuth.getInstance(app))
            }
            val app = FirebaseApp.getApps(context).find { it.name == FirebaseApp.DEFAULT_APP_NAME } ?: return null
            return if (app.options.projectId == sms.projectId) PhoneCodes(FirebaseAuth.getInstance(app)) else null
        }
        private const val LOCAL = "local-sms"

        private fun plain(e: FirebaseException) = words((e as? FirebaseAuthException)?.errorCode, e is FirebaseTooManyRequestsException, e is FirebaseNetworkException)
            .also { android.util.Log.w("PhoneCodes", "Firebase refused", e) }
        /** Firebase's reasons, in words. */
        fun words(code: String?, tooMany: Boolean = false, offline: Boolean = false) = ApiError(code ?: "sms", when {
            offline -> "You're offline. Check your connection and try again."
            tooMany || code == "ERROR_TOO_MANY_REQUESTS" -> "Too many codes for now. Try again later."
            code == "ERROR_INVALID_PHONE_NUMBER" || code == "ERROR_MISSING_PHONE_NUMBER" -> "That number can't get a text. Check it and try again."
            code == "ERROR_INVALID_VERIFICATION_CODE" || code == "ERROR_MISSING_VERIFICATION_CODE" -> "That code isn't right. Check the text and try again."
            code == "ERROR_SESSION_EXPIRED" -> "That code has expired. Ask for a new one."
            code == "ERROR_QUOTA_EXCEEDED" -> "Text messages are used up for today. Use another way to sign in."
            else -> "Couldn't text you a code right now. Try again, or use another way to sign in."
        }, 0)
    }
}

private suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { c -> addOnCompleteListener { t -> t.exception?.let(c::resumeWithException) ?: c.resume(t.result) } }
