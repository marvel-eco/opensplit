package eco.marvel.spliteco

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.*
import androidx.activity.compose.setContent
import androidx.compose.animation.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.dp
import androidx.core.content.IntentCompat
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import eco.marvel.spliteco.screens.Main
import eco.marvel.spliteco.screens.Welcome

class App : Application() {
    lateinit var store: Store
    override fun onCreate() { super.onCreate(); Prefs.open(this); store = Store(this) }
}

class MainActivity : ComponentActivity() {
    private val store get() = (application as App).store

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store.launch()
        if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) opened(intent)
        setContent { SplitEcoTheme(Prefs.appearance) { CompositionLocalProvider(LocalStore provides store) {
            val dark = P.dark; val view = LocalView.current
            LaunchedEffect(view) { Haptics.attach(view) }
            LaunchedEffect(dark) {
                val clear = android.graphics.Color.TRANSPARENT; val bars = if (dark) SystemBarStyle.dark(clear) else SystemBarStyle.light(clear, clear)
                enableEdgeToEdge(bars, bars)
                if (android.os.Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
            }
            Box(Modifier.fillMaxSize().background(P.page)) {
                AnimatedContent(store.phase, label = "phase", transitionSpec = { fadeIn(Motion.page()) togetherWith fadeOut(Motion.fade()) }) { when (it) {
                    Store.Phase.Launching -> Box(Modifier.fillMaxSize(), Alignment.Center) { BrandCoin(96.dp) { 0f } }
                    Store.Phase.SignedOut -> Box(Modifier.fillMaxSize()) { Welcome(); Toasts(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().imePadding().padding(bottom = 90.dp)) }
                    Store.Phase.Ready -> Main()
                } }
            }
        } } }
    }
    override fun onResume() { super.onResume(); store.wake() }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); opened(intent) }

    /** The browser hands a Google sign-in back as spliteco://auth?code=…, and an invite opens as spliteco://join?code=…
     *  Links to spliteco.app come here too, once the website names this app (see the README). */
    private fun opened(i: Intent?) {
        // Only what the other app has lent us: a file path could name one of our own.
        if (i?.action == Intent.ACTION_SEND) { IntentCompat.getParcelableExtra(i, Intent.EXTRA_STREAM, Uri::class.java)?.takeIf { it.scheme == "content" }?.let(store::receive); return }
        // A notification: Android's own copy and ours both carry the message's url.
        i?.getStringExtra("url")?.let { store.push.tapped = PushLink.of(it); return }
        val u = i?.data ?: return
        if (u.scheme == "spliteco" && u.host == "auth") { store.returned.tryEmit(u.getQueryParameter("code")); return }
        // Kept if you have to sign in first.
        when (val o = Opened.of(u.toString())) { is Opened.Invite -> store.invite = o.code; is Opened.Page -> store.push.tapped = o.link; null -> {} }
    }
}
