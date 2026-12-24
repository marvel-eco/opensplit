package eco.marvel.spliteco.screens

import android.net.Uri
import android.util.Base64
import androidx.activity.compose.BackHandler
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import eco.marvel.spliteco.BuildConfig
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.ApiError
import eco.marvel.spliteco.core.Haptics
import eco.marvel.spliteco.core.Prefs
import eco.marvel.spliteco.core.StartR
import eco.marvel.spliteco.core.TokenR
import eco.marvel.spliteco.design.BrandCoin
import eco.marvel.spliteco.design.Digits
import eco.marvel.spliteco.design.LocalStore
import eco.marvel.spliteco.design.MainButton
import eco.marvel.spliteco.design.Motion
import eco.marvel.spliteco.design.P
import eco.marvel.spliteco.design.RoundButton
import java.security.MessageDigest
import java.security.SecureRandom
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Serializable private data class ProvidersR(val providers: List<Provider>) { @Serializable data class Provider(val id: String) }
private enum class Step { Hello, Email, Code }


/**
 * Sign-in as one continuous surface: the coin parts to welcome you, steps
 * aside while you type, and closes when you are in.
 */
@Composable fun Welcome() {
    val store = LocalStore.current; val scope = rememberCoroutineScope(); val context = LocalContext.current
    var step by rememberSaveable { mutableStateOf(Step.Hello) }
    var email by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var challenge by rememberSaveable { mutableStateOf("") }
    var hint by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    var google by remember { mutableStateOf(false) }
    val gap = remember { Animatable(0f) }; val land = remember { Animatable(0.7f) }; val shake = remember { Animatable(0f) }

    fun fail(e: Throwable) { if (e is CancellationException) throw e; Haptics.error(); problem = (e as? ApiError)?.message ?: "Something went wrong. Try again."; scope.launch { shake.shiver() } }
    fun to(s: Step) { step = s; problem = null; if (s != Step.Code) code = "" }
    suspend fun enter(token: String) {
        scope.launch { gap.animateTo(0f, Motion.coin()) }; Haptics.success()
        try { store.signedIn(token) } catch (e: Exception) { gap.animateTo(1f, Motion.coin()); fail(e) }
    }
    fun send() { if (busy || "@" !in email) return; busy = true; scope.launch {
        try {
            val r = store.api.send<StartR>("POST", "/v1/auth/login/start", buildJsonObject { put("email", email.trim()) })
            challenge = r.challengeId; hint = r.delivery.emailHint; to(Step.Code)
            // A local or stage server answers with the code itself.
            if (BuildConfig.DEBUG) r.delivery.code?.let { delay(700); code = it }
        } catch (e: Exception) { fail(e) } finally { busy = false }
    } }
    fun finish() { if (busy || code.length != 6) return; busy = true; scope.launch {
        try { enter(store.api.send<TokenR>("POST", "/v1/auth/login/complete", buildJsonObject { put("challengeId", challenge); put("code", code) }).token) }
        catch (e: Exception) { code = ""; fail(e) } finally { busy = false }
    } }
    /** PKCE through a browser tab, then a single-use code for the session (mobile-apps design §3). */
    fun withGoogle() {
        fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        val verifier = b64(ByteArray(48).also { SecureRandom().nextBytes(it) }); Prefs.verifier = verifier
        val u = Uri.parse(store.api.base + "/v1/auth/oauth/google/start").buildUpon().appendQueryParameter("return_to", "https://spliteco.app/auth/callback").appendQueryParameter("native", "1")
            .appendQueryParameter("challenge", b64(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))).build()
        runCatching { CustomTabsIntent.Builder().build().launchUrl(context, u) }.onFailure { fail(ApiError("browser", "No browser found to sign in with.", 0)) }
    }

    LaunchedEffect(Unit) {
        launch { land.animateTo(1f, Motion.coin()) }
        delay(420); launch { gap.animateTo(1f, Motion.coin()) }
        runCatching { google = store.api.get<ProvidersR>("/v1/auth/oauth/providers").providers.any { it.id == "google" } }
    }
    LaunchedEffect(Unit) { store.returned.collect { back ->
        store.returned.resetReplayCache()
        val verifier = Prefs.verifier ?: return@collect
        Prefs.verifier = null; busy = true
        try {
            if (back == null) throw ApiError("oauth", "Google sign-in didn't finish. Try again.", 0)
            enter(store.api.send<TokenR>("POST", "/v1/auth/native/exchange", buildJsonObject { put("code", back); put("verifier", verifier) }).token)
        } catch (e: Exception) { fail(e) } finally { busy = false }
    } }
    LaunchedEffect(code) { if (code.length == 6) finish() }
    BackHandler(step != Step.Hello) { to(if (step == Step.Code) Step.Email else Step.Hello) }

    val hello = step == Step.Hello
    val size by animateDpAsState(if (hello) 136.dp else 60.dp, Motion.page(), label = "coin")
    Box(Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
        Column(Modifier.fillMaxSize().widthIn(max = 520.dp).align(Alignment.Center).padding(horizontal = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(Modifier.weight(1f))
            BrandCoin(size, Modifier.graphicsLayer { scaleX = land.value; scaleY = land.value }) { gap.value }
            Spacer(Modifier.height(if (hello) 40.dp else 24.dp))
            AnimatedContent(step, label = "step", transitionSpec = {
                val d = if (targetState > initialState) 1 else -1
                (slideInHorizontally(Motion.page()) { it / 5 * d } + fadeIn(Motion.page())) togetherWith (slideOutHorizontally(Motion.page()) { -it / 5 * d } + fadeOut(Motion.fade()))
            }) { s -> Column(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
                Text(when (s) { Step.Hello -> "Split it, and move on"; Step.Email -> "What's your email?"; Step.Code -> "Enter your code" },
                    style = if (s == Step.Hello) MaterialTheme.typography.headlineLarge else MaterialTheme.typography.headlineSmall, color = P.ink, textAlign = TextAlign.Center)
                Text(when (s) { Step.Hello -> "Share what you spend with friends. SplitEco keeps count of who owes whom."; Step.Email -> "We'll send you a six-digit code. No password."; Step.Code -> "It's on its way to $hint." },
                    style = MaterialTheme.typography.bodyLarge, color = P.muted, textAlign = TextAlign.Center)
                val focus = remember { FocusRequester() }
                if (s != Step.Hello) LaunchedEffect(Unit) { focus.requestFocus() }
                Box(Modifier.padding(top = 16.dp).graphicsLayer { translationX = shake.value * density }) { when (s) {
                    Step.Hello -> {}
                    Step.Email -> BasicTextField(email, { email = it }, Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = "Email" }, singleLine = true, cursorBrush = SolidColor(P.ink),
                        textStyle = MaterialTheme.typography.titleLarge.copy(color = P.ink, textAlign = TextAlign.Center, fontWeight = FontWeight.Medium),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Go, autoCorrectEnabled = false), keyboardActions = KeyboardActions { send() },
                    ) { field -> Box(Modifier.fillMaxWidth().background(P.card, RoundedCornerShape(18.dp)).heightIn(min = 60.dp).padding(horizontal = 16.dp), Alignment.Center) {
                        if (email.isEmpty()) Text("you@example.com", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Medium, color = P.muted); field() } }
                    Step.Code -> BasicTextField(code, { v -> code = v.filter(Char::isDigit).take(6) }, Modifier.focusRequester(focus).semantics { contentDescription = "Six-digit code" }, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    ) { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { repeat(6) { i ->
                        Box(Modifier.size(46.dp, 58.dp).background(P.card, RoundedCornerShape(14.dp)).border(2.dp, if (i == code.length) P.ink else P.card, RoundedCornerShape(14.dp)), Alignment.Center) {
                            code.getOrNull(i)?.let { Text("$it", style = MaterialTheme.typography.headlineSmall.merge(Digits), color = P.ink) } } } } }
                } }
                problem?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = P.owe, textAlign = TextAlign.Center) }
            } }
            Spacer(Modifier.weight(if (hello) 1.6f else 1f))
            AnimatedVisibility(hello && google) { MainButton("Continue with Google", Modifier.padding(bottom = 12.dp), !busy) { withGoogle() } }
            MainButton(when (step) { Step.Hello -> "Continue with email"; Step.Email -> "Send code"; Step.Code -> "Sign in" }, Modifier.padding(bottom = 16.dp), hello || step == Step.Email && "@" in email || code.length == 6, busy = busy) { when (step) { Step.Hello -> to(Step.Email); Step.Email -> send(); Step.Code -> finish() } }
        }
        if (!hello) RoundButton(R.drawable.ic_arrow_back, "Back", Modifier.padding(4.dp)) { to(if (step == Step.Code) Step.Email else Step.Hello) }
    }
}
