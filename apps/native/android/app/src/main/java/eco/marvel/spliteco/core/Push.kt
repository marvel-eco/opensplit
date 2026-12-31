package eco.marvel.spliteco.core

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import eco.marvel.spliteco.App
import eco.marvel.spliteco.MainActivity
import eco.marvel.spliteco.R
import java.net.URI
import java.net.URLDecoder
import kotlin.coroutines.resume
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Where a tapped notification opens. The server sends the website's own path, such as /orgs?group=…&expense=… */
data class PushLink(val group: String? = null, val expense: String? = null, val insights: Boolean = false, val friend: String? = null) {
    companion object {
        // Only what an ID can look like: these end up in API paths.
        private val id = Regex("[A-Za-z0-9_\\-]{1,80}")
        fun of(path: String): PushLink {
            val q = path.substringAfter('?', "").split('&').associate { it.substringBefore('=') to runCatching { URLDecoder.decode(it.substringAfter('=', ""), "UTF-8") }.getOrDefault("") }
            val g = q["group"]?.takeIf(id::matches); val e = q["expense"]?.takeIf(id::matches); val f = q["friend"]?.takeIf(id::matches)
            return PushLink(g, e, g == null && e == null && "insights" in q, if (g == null && e == null) f else null)
        }
    }
}

/** An address the phone hands to the app: an invite, or a page of the website that the app has too. */
sealed interface Opened {
    data class Invite(val code: String) : Opened
    data class Page(val link: PushLink) : Opened
    companion object {
        /** Null when there is nothing in it to open, such as the website's front page or a payment link, which is for people without the app. */
        fun of(url: String): Opened? {
            val u = runCatching { URI(url) }.getOrNull() ?: return null
            val web = u.scheme == "https" && (u.host == "spliteco.app" || u.host == "www.spliteco.app"); val path = u.path.orEmpty().trimEnd('/')
            if (web && path == "/join" || u.scheme == "spliteco" && u.host == "join") return inviteCode(url).takeIf { "://" !in it && it.isNotEmpty() }?.let(::Invite)
            return if (web && path == "/orgs") PushLink.of("?${u.rawQuery.orEmpty()}").takeIf { it != PushLink() }?.let(::Page) else null
        }
    }
}

/**
 * Notifications on this phone. Firebase gives the phone an address, the server
 * sends to it, and logging out takes it away. Without google-services.json in
 * the build, all of it stays off and nobody is asked.
 */
class Push(private val context: Context, private val api: Api) {
    val ready = FirebaseApp.getApps(context).isNotEmpty()
    var on by mutableStateOf(false); private set
    /** Turned off for SplitEco in the phone's own settings. */
    var blocked by mutableStateOf(false); private set
    /** A tapped notification, until the app has opened it. */
    var tapped by mutableStateOf<PushLink?>(null)
    private var sent: String? = null
    private val turn = Mutex()

    init { context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL, "Expenses and payments", NotificationManager.IMPORTANCE_HIGH)) }

    private val allowed get() = NotificationManagerCompat.from(context).areNotificationsEnabled()
    /** Android 13 and later ask first; once, after you sign in. */
    val asks get() = ready && Build.VERSION.SDK_INT >= 33 && !Prefs.pushAsked && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED

    /** You are in, or back in the app: keep the server's address for this phone right. */
    suspend fun sync() = turn.withLock {
        if (!ready || api.token == null) return@withLock
        blocked = !allowed && !asks
        if (!allowed || Prefs.pushOff) { drop(); return@withLock }
        on = true
        val token = address() ?: return@withLock
        if (token == sent) return@withLock
        // Anything that fails here is tried again the next time the app opens.
        runCatching {
            Prefs.pushToken?.let { old -> if (old != token) tell("DELETE", old) }
            tell("POST", token)
            sent = token; Prefs.pushToken = token
        }
        Unit
    }
    /** The switch in Notifications. */
    suspend fun set(want: Boolean) { Prefs.pushOff = !want; if (!want) on = false; sync() }
    /** Logging out: the next person on this phone starts fresh. */
    suspend fun signOut() = turn.withLock { Prefs.pushOff = false; drop() }

    /** Dropping Firebase's address too means nothing arrives even if the server can't be told. */
    private suspend fun drop() {
        on = false; sent = null
        val old = Prefs.pushToken ?: return
        Prefs.pushToken = null
        FirebaseMessaging.getInstance().deleteToken()
        if (api.token != null) runCatching { tell("DELETE", old) }
    }
    private suspend fun tell(method: String, token: String) = api.run(method, "/splits/push/native", buildJsonObject { put("token", token); put("platform", "android") })
    private suspend fun address(): String? = suspendCancellableCoroutine { c -> FirebaseMessaging.getInstance().token.addOnCompleteListener { c.resume(if (it.isSuccessful) it.result else null) } }

    fun settings() = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)

    companion object { const val CHANNEL = "activity" }
}

class PushService : FirebaseMessagingService() {
    private val store get() = (application as App).store
    override fun onNewToken(token: String) { if (Prefs.pushToken != null) store.syncPush() }
    /** Only while the app is open: otherwise Android shows the notification by itself. */
    override fun onMessageReceived(m: RemoteMessage) {
        val n = m.notification ?: return
        val manager = NotificationManagerCompat.from(this)
        if (!manager.areNotificationsEnabled()) return
        val tag = m.data["tag"] ?: m.messageId
        val open = PendingIntent.getActivity(this, tag.hashCode(), Intent(this, MainActivity::class.java).putExtra("url", m.data["url"].orEmpty()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        try {
            manager.notify(tag, 0, NotificationCompat.Builder(this, Push.CHANNEL).setSmallIcon(R.drawable.ic_notify).setColor(getColor(R.color.coin))
                .setContentTitle(n.title).setContentText(n.body).setStyle(NotificationCompat.BigTextStyle().bigText(n.body)).setContentIntent(open).setAutoCancel(true).setPriority(NotificationCompat.PRIORITY_HIGH).build())
        } catch (_: SecurityException) {} // Turned off between the check and now.
    }
}
