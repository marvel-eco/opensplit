package eco.marvel.spliteco.screens

import android.net.Uri
import android.util.Base64
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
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
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import eco.marvel.spliteco.BuildConfig
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.ApiError
import eco.marvel.spliteco.core.Country
import eco.marvel.spliteco.core.Haptics
import eco.marvel.spliteco.core.PhoneCodes
import eco.marvel.spliteco.core.PhoneMethodsR
import eco.marvel.spliteco.core.PhoneSignInR
import eco.marvel.spliteco.core.Prefs
import eco.marvel.spliteco.core.StartR
import eco.marvel.spliteco.core.TokenR
import eco.marvel.spliteco.design.BrandCoin
import eco.marvel.spliteco.design.Digits
import eco.marvel.spliteco.design.Glyph
import eco.marvel.spliteco.design.LinkButton
import eco.marvel.spliteco.design.LocalStore
import eco.marvel.spliteco.design.MainButton
import eco.marvel.spliteco.design.Menu
import eco.marvel.spliteco.design.MenuRow
import eco.marvel.spliteco.design.Motion
import eco.marvel.spliteco.design.P
import eco.marvel.spliteco.design.RoundButton
import java.security.MessageDigest
import java.security.SecureRandom
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Serializable private data class ProvidersR(val providers: List<Provider>) { @Serializable data class Provider(val id: String) }
private enum class Step { Hello, Phone, Email, Code, Name }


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
    // By phone: Firebase's codes, null until the server says they are on; the text on its way; and a proved number waiting for a name.
    val activity = LocalActivity.current
    var codes by remember { mutableStateOf<PhoneCodes?>(null) }
    var iso by rememberSaveable { mutableStateOf("IN") }
    var phone by rememberSaveable { mutableStateOf("") }
    var texted by rememberSaveable { mutableStateOf<String?>(null) }
    var proof by remember { mutableStateOf<String?>(null) }
    var name by rememberSaveable { mutableStateOf("") }
    var wait by remember { mutableIntStateOf(0) }
    var job by remember { mutableStateOf<Job?>(null) }
    val number = Country.e164(iso, phone)
    val gap = remember { Animatable(0f) }; val land = remember { Animatable(0.7f) }; val shake = remember { Animatable(0f) }

    fun fail(e: Throwable) { if (e is CancellationException) throw e; Haptics.error(); problem = (e as? ApiError)?.message ?: "Something went wrong. Try again."; scope.launch { shake.shiver() } }
    fun to(s: Step) { step = s; problem = null; if (s != Step.Code) code = "" }
    /** One thing at a time: going back, or asking again, ends what was running. */
    fun work(block: suspend () -> Unit) { if (busy) return; busy = true; problem = null; job?.cancel(); job = scope.launch {
        try { block(); busy = false } catch (e: CancellationException) { throw e } catch (e: Exception) { busy = false; fail(e) }
    } }
    fun back() { job?.cancel(); busy = false; to(when (step) { Step.Code -> if (texted != null) Step.Phone else Step.Email; Step.Name -> Step.Phone; else -> Step.Hello }) }
    suspend fun enter(token: String) {
        scope.launch { gap.animateTo(0f, Motion.coin()) }; Haptics.success()
        try { withContext(NonCancellable) { store.signedIn(token) } } catch (e: Exception) { gap.animateTo(1f, Motion.coin()); throw e }
    }
    fun mail() { if ("@" !in email) return; work {
        val r = store.api.send<StartR>("POST", "/v1/auth/login/start", buildJsonObject { put("email", email.trim()) })
        challenge = r.challengeId; hint = r.delivery.emailHint; texted = null; wait = 30; to(Step.Code)
        // A local or stage server answers with the code itself.
        if (BuildConfig.DEBUG) r.delivery.code?.let { delay(700); code = it }
    } }
    /** A proved number signs its owner in. One without an account goes on to a name, which makes the account. */
    suspend fun known(token: String, called: String? = null) {
        val r = store.api.send<PhoneSignInR>("POST", "/v1/auth/phone/sms", buildJsonObject { put("idToken", token); called?.let { put("name", it) } })
        if (r.token != null) enter(r.token) else { proof = token; to(Step.Name) }
    }
    fun text() { val c = codes; val to = number; if (c == null || to == null || activity == null) return; work {
        c.send(activity, to).collect { when (it) {
            is PhoneCodes.Step.Sent -> { texted = it.id; wait = 30; code = ""; step = Step.Code; busy = false }
            // Android read the text: show what it read, and go in.
            is PhoneCodes.Step.Known -> { busy = true; it.proof.smsCode?.let { read -> code = read }; known(c.prove(it.proof)) }
        } }
    } }
    fun finish() { if (code.length != 6) return; work {
        try {
            val id = texted
            if (id == null) enter(store.api.send<TokenR>("POST", "/v1/auth/login/complete", buildJsonObject { put("challengeId", challenge); put("code", code) }).token)
            else known((codes ?: throw PhoneCodes.words(null)).prove(id, code))
        } catch (e: Exception) { if (e !is CancellationException) code = ""; throw e }
    } }
    fun join() { val called = name.trim(); if (called.isEmpty()) return; val p = proof ?: return to(Step.Phone); work {
        // The proof lasts a quarter of an hour; after that the number needs a new code.
        try { known(p, called) } catch (e: ApiError) { if (e.status == 401) { proof = null; to(Step.Phone) }; throw e }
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
        // Without these there may be no way in, so a phone that is offline now asks again.
        while (true) {
            try {
                google = store.api.get<ProvidersR>("/v1/auth/oauth/providers").providers.any { it.id == "google" }
                codes = store.api.get<PhoneMethodsR>("/v1/auth/phone/methods").sms?.let { PhoneCodes.of(context.applicationContext, store.api, it) }
                break
            } catch (_: ApiError) { delay(4_000) }
        }
    }
    LaunchedEffect(wait) { if (wait > 0) { delay(1_000); wait-- } }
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
    BackHandler(step != Step.Hello) { back() }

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
                Text(when (s) { Step.Hello -> "Split it, and move on"; Step.Phone -> "What's your number?"; Step.Email -> "What's your email?"; Step.Code -> "Enter your code"; Step.Name -> "What's your name?" },
                    style = if (s == Step.Hello) MaterialTheme.typography.headlineLarge else MaterialTheme.typography.headlineSmall, color = P.ink, textAlign = TextAlign.Center)
                Text(when (s) { Step.Hello -> "Share what you spend with friends. SplitEco keeps count of who owes whom."; Step.Phone -> "We'll text you a six-digit code. If you're new, this makes your account."; Step.Email -> "We'll send you a six-digit code. No password."
                    Step.Code -> "It's on its way to ${if (texted != null) Country.pretty(number.orEmpty()) else hint}."; Step.Name -> "This is how friends see you in groups and expenses." },
                    style = MaterialTheme.typography.bodyLarge, color = P.muted, textAlign = TextAlign.Center)
                val focus = remember { FocusRequester() }
                if (s != Step.Hello) LaunchedEffect(Unit) { focus.requestFocus() }
                Box(Modifier.padding(top = 16.dp).graphicsLayer { translationX = shake.value * density }) { when (s) {
                    Step.Hello -> {}
                    Step.Phone -> NumberField(iso, phone, focus, { iso = it }, { v -> Country.split(v, iso)?.let { (c, rest) -> iso = c; phone = rest } ?: run { phone = v.take(20) } }) { text() }
                    Step.Name -> BigField(name, { name = it.take(80) }, "Your name", focus, KeyboardOptions(KeyboardCapitalization.Words, imeAction = ImeAction.Go), ContentType.PersonFullName) { join() }
                    Step.Email -> BigField(email, { email = it }, "you@example.com", focus, KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Go, autoCorrectEnabled = false), ContentType.EmailAddress, "Email") { mail() }
                    Step.Code -> BasicTextField(code, { v -> code = v.filter(Char::isDigit).take(6) }, Modifier.focusRequester(focus).semantics { contentDescription = "Six-digit code"; contentType = ContentType.SmsOtpCode }, singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    ) { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { repeat(6) { i ->
                        Box(Modifier.size(46.dp, 58.dp).background(P.card, RoundedCornerShape(14.dp)).border(2.dp, if (i == code.length) P.ink else P.card, RoundedCornerShape(14.dp)), Alignment.Center) {
                            code.getOrNull(i)?.let { Text("$it", style = MaterialTheme.typography.headlineSmall.merge(Digits), color = P.ink) } } } } }
                } }
                problem?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = P.owe, textAlign = TextAlign.Center) }
            } }
            Spacer(Modifier.weight(if (hello) 1.6f else 1f))
            val byPhone = codes != null
            AnimatedVisibility(hello && byPhone) { MainButton("Continue with phone number", Modifier.padding(bottom = 12.dp), !busy) { to(Step.Phone) } }
            AnimatedVisibility(hello && google) { MainButton("Continue with Google", Modifier.padding(bottom = 12.dp), !busy, quiet = byPhone) { withGoogle() } }
            if (hello && byPhone) LinkButton("Use email instead", Modifier.padding(bottom = 8.dp), !busy) { to(Step.Email) }
            else MainButton(when (step) { Step.Hello -> "Continue with email"; Step.Phone, Step.Email -> "Send code"; Step.Code -> "Sign in"; Step.Name -> "Create account" }, Modifier.padding(bottom = if (step == Step.Code) 4.dp else 16.dp),
                when (step) { Step.Hello -> true; Step.Phone -> number != null && byPhone; Step.Email -> "@" in email; Step.Code -> code.length == 6; Step.Name -> name.isNotBlank() }, busy = busy,
            ) { when (step) { Step.Hello -> to(Step.Email); Step.Phone -> text(); Step.Email -> mail(); Step.Code -> finish(); Step.Name -> join() } }
            if (step == Step.Code) LinkButton(if (wait > 0) "Send a new code in ${wait}s" else "Send a new code", Modifier.padding(bottom = 8.dp), !busy && wait == 0) { if (texted != null) text() else mail() }
        }
        if (!hello) RoundButton(R.drawable.ic_arrow_back, "Back", Modifier.padding(4.dp)) { back() }
    }
}

/** The one answer a step asks for, large and in the middle. */
@Composable private fun BigField(value: String, change: (String) -> Unit, hint: String, focus: FocusRequester, keys: KeyboardOptions, fill: ContentType, label: String = hint, start: (@Composable () -> Unit)? = null, go: () -> Unit) {
    val style = MaterialTheme.typography.titleLarge.merge(Digits).copy(color = P.ink, fontWeight = FontWeight.Medium, textAlign = if (start == null) TextAlign.Center else TextAlign.Start)
    Row(Modifier.fillMaxWidth().background(P.card, RoundedCornerShape(18.dp)).heightIn(min = 60.dp).padding(end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
        start?.invoke() ?: Spacer(Modifier.width(16.dp))
        BasicTextField(value, change, Modifier.weight(1f).focusRequester(focus).semantics { contentDescription = label; contentType = fill }, singleLine = true, cursorBrush = SolidColor(P.ink), textStyle = style,
            keyboardOptions = keys, keyboardActions = KeyboardActions { go() },
        ) { field -> Box(Modifier.fillMaxWidth().heightIn(min = 60.dp), if (start == null) Alignment.Center else Alignment.CenterStart) {
            if (value.isEmpty()) Text(hint, Modifier.clearAndSetSemantics { }, P.muted, style = style.copy(color = P.muted), maxLines = 1); field() } }
    }
}

@Composable private fun NumberField(iso: String, value: String, focus: FocusRequester, pick: (String) -> Unit, change: (String) -> Unit, go: () -> Unit) {
    var open by remember { mutableStateOf(false) }; val country = Country.of(iso)
    BigField(value, change, "Mobile number", focus, KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Go), ContentType.PhoneNumber, start = {
        Box {
            Row(Modifier.clip(RoundedCornerShape(18.dp)).clickable(role = Role.DropdownList) { open = true }.semantics(true) { contentDescription = "Country, ${country.name}" }.heightIn(min = 60.dp).padding(start = 16.dp, end = 10.dp),
                Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                Text("${country.flag} +${country.dial}", Modifier.clearAndSetSemantics { }, P.ink, style = MaterialTheme.typography.titleLarge.merge(Digits), fontWeight = FontWeight.Medium, maxLines = 1)
                Glyph(R.drawable.ic_expand_more, size = 20.dp, tint = P.muted)
            }
            Menu(open, { open = false }) { Country.all.forEach { c -> MenuRow("${c.name} +${c.dial}", chosen = c.iso == iso, picture = { Text(c.flag, style = MaterialTheme.typography.titleLarge) }) { pick(c.iso); open = false } } }
        }
    }, go = go)
}
