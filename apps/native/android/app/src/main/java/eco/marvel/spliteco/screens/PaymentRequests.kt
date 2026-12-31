package eco.marvel.spliteco.screens

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.*
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.io.File
import java.time.LocalDateTime
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

// The picture

private fun face(weight: Int): Typeface = if (Build.VERSION.SDK_INT >= 28) Typeface.create(Typeface.SANS_SERIF, weight, false) else Typeface.create(if (weight == 600) "sans-serif-medium" else "sans-serif", if (weight == 700) Typeface.BOLD else Typeface.NORMAL)
private fun paintCard(c: CardWords): Bitmap {
    val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply { fontFeatureSettings = "tnum" }
    val l = layoutCard(c) { t, size, weight -> ink.textSize = size; ink.typeface = face(weight); ink.measureText(t) }
    val picture = Bitmap.createBitmap(CARD_WIDTH, l.height, Bitmap.Config.ARGB_8888); val on = Canvas(picture); on.drawColor(android.graphics.Color.WHITE)
    l.parts.forEach { p -> when (p) {
        is CardPart.Words -> { ink.color = p.color.toInt(); ink.textSize = p.size; ink.typeface = face(p.weight); ink.textAlign = if (p.right) Paint.Align.RIGHT else Paint.Align.LEFT; on.drawText(p.text, p.x, p.y, ink) }
        is CardPart.Block -> { ink.color = p.color.toInt(); on.drawRoundRect(p.x, p.y, p.x + p.w, p.y + p.h, p.radius, p.radius, ink) }
        is CardPart.Coin -> listOf(Triple(halves.first, CoinDark, -1f), Triple(halves.second, CoinLight, 1f)).forEach { (path, color, s) ->
            // The coin fills the middle half of the logo's grid, as in BrandCoin.
            val k = p.size * 2 / 512; on.save(); on.translate(p.x - p.size / 2 + s * 22.8f * k, p.y - p.size / 2 - s * 25.2f * k); on.scale(k, k); ink.color = color.toArgb(); on.drawPath(path.asAndroidPath(), ink); on.restore()
        }
        is CardPart.Code -> {
            // Whole pixels for each square: soft edges make a code hard to scan.
            val rows = codeSquares(p.text); val cell = (p.size / rows.size).toInt(); val start = ((p.size - cell * rows.size) / 2).toInt(); val square = Paint().apply { color = android.graphics.Color.BLACK }
            rows.forEachIndexed { r, row -> row.forEachIndexed { i, dark -> if (dark) { val x = p.x + start + i * cell; val y = p.y + start + r * cell; on.drawRect(x, y, x + cell, y + cell, square) } } }
        }
    } }
    return picture
}
/** The picture as a file that only the app it is shared with can read. Older ones go after an hour. */
private suspend fun lend(context: Context, picture: Bitmap): Uri = withContext(Dispatchers.IO) {
    val dir = File(context.cacheDir, "cards").apply { mkdirs() }; val now = System.currentTimeMillis()
    dir.listFiles()?.forEach { if (now - it.lastModified() > 3_600_000) it.delete() }
    val file = File(dir, "SplitEco-$now.png"); file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    FileProvider.getUriForFile(context, "${context.packageName}.files", file)
}

// Sharing it

private const val CHOSEN = "eco.marvel.spliteco.CARD_SHARED"
private class Out(val request: PaymentRequest, val before: PaymentRequest?, val cents: Long)

/** Ask someone without an account to pay, or tell them you've paid. The card is shown as it will go out. [start] is what they owe in one group, when it starts from there. */
@Composable fun ShareRequest(person: String, start: Money?, close: () -> Unit) {
    val s = LocalStore.current; val context = LocalContext.current; val name = s.name(person); val first = firstName(name)
    var currency by remember { mutableStateOf("") }; var text by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }; val at = remember { LocalDateTime.now() }
    fun begin(x: PairSum, most: Long = Long.MAX_VALUE) { currency = x.currency; text = Amount.text(if (x.balanceCents > 0) minOf(x.balanceCents, most) else -x.balanceCents) }
    val l = rememberLoad(person) { s.pairSums(person).also { all ->
        (all.firstOrNull { it.currency == start?.currency } ?: all.firstOrNull())?.let { begin(it, start?.takeIf { m -> m.currency == it.currency }?.amountCents ?: Long.MAX_VALUE) }
        // To know a link they already have.
        try { s.fetchRequests() } catch (e: CancellationException) { throw e } catch (_: Exception) { }
    } }
    val sum = l.value?.firstOrNull { it.currency == currency }; val ask = sum == null || sum.balanceCents >= 0; val kind = if (ask) RequestKind.Ask else RequestKind.Sent
    Sheet(if (ask) "Ask $first to pay" else "Tell $first you’ve paid", close) { hide ->
        if (l.failed) return@Sheet EmptyNote("Couldn't load this", "Check your connection, then try again.", "Try again") { l.again() }
        val all = l.value ?: return@Sheet Box(Modifier.fillMaxWidth().height(260.dp), Alignment.Center) { CircularProgressIndicator(color = P.ink) }
        if (sum == null) return@Sheet EmptyNote("You and $first are settled up", "There's nothing to ask for.")
        val whole = kotlin.math.abs(sum.balanceCents); val typed = typedAmount(text); val cents = typed?.takeIf { it <= whole }; val upi = s.data.handles[s.myId]
        val words = CardWords(kind, cents ?: whole, sum, s.data.me.displayName ?: "Me", name, upi, at)
        var picture by remember { mutableStateOf<Bitmap?>(null) }
        LaunchedEffect(words) { picture = withContext(Dispatchers.Default) { paintCard(words) } }

        fun done(cents: Long) { Haptics.success(); s.say(if (ask) "Request for ${cents.moneyExact(sum.currency)} shared" else "Told $first you've paid"); hide() }
        var out by remember { mutableStateOf<Out?>(null) }; val chosen = remember { booleanArrayOf(false) }
        DisposableEffect(Unit) {
            val heard = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { chosen[0] = true } }
            ContextCompat.registerReceiver(context, heard, IntentFilter(CHOSEN), ContextCompat.RECEIVER_NOT_EXPORTED); onDispose { context.unregisterReceiver(heard) }
        }
        val chooser = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
            val o = out ?: return@rememberLauncherForActivityResult; out = null; busy = true
            s.attempt { try {
                // What was chosen is told separately, and can come a moment later. Copying ends with OK instead.
                delay(700)
                if (chosen[0] || r.resultCode == Activity.RESULT_OK) done(o.cents)
                // Nothing went out: take a new link back, and leave one they already have as it was.
                else if (o.request.createdAt == o.request.sharedAt) s.stopLink(o.request)
                else if (o.before != null && o.before.amountCents != o.cents) s.askToPay(person, Money(sum.currency, o.before.amountCents))
            } finally { busy = false } }
        }
        fun make(then: suspend (Out) -> Unit) { val c = cents; if (c == null || busy) return; busy = true
            val before = s.requests.firstOrNull { it.personUserId == person && it.currency == sum.currency }
            s.attempt { try { then(Out(s.askToPay(person, Money(sum.currency, c)), before, c)) } finally { busy = false } }
        }
        suspend fun card(o: Out): Intent {
            val uri = lend(context, withContext(Dispatchers.Default) { paintCard(words.copy(cents = o.cents)) })
            return Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_TEXT, "${shareWords(kind, o.cents.moneyExact(sum.currency), name)}\n${o.request.link}")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = ClipData.newRawUri("", uri) }
        }
        val whatsapp = remember { listOf("com.whatsapp", "com.whatsapp.w4b").firstOrNull { Intent(Intent.ACTION_SEND).setType("image/png").setPackage(it).resolveActivity(context.packageManager) != null } }
        fun others() = make { o ->
            val tell = PendingIntent.getBroadcast(context, 0, Intent(CHOSEN).setPackage(context.packageName), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val i = Intent.createChooser(card(o), null, tell.intentSender); if (Build.VERSION.SDK_INT >= 35) i.putExtra(Intent.EXTRA_CHOOSER_RESULT_INTENT_SENDER, tell.intentSender)
            chosen[0] = false; out = o; chooser.launch(i)
        }

        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp), Arrangement.spacedBy(12.dp)) {
            if (all.size > 1) Segments(all, sum, { kotlin.math.abs(it.balanceCents).moneyShort(it.currency) }) { begin(it) }
            val about = "The card: ${(cents ?: whole).moneyExact(sum.currency)}, how it adds up" + if (ask && upi != null && sum.currency == "INR") ", a code to scan and your UPI ID" else ""
            val shape = RoundedCornerShape(22.dp); val shown = picture
            if (shown != null) Image(shown.asImageBitmap(), about, Modifier.fillMaxWidth().clip(shape).border(1.dp, P.line, shape), contentScale = ContentScale.FillWidth) else Box(Modifier.fillMaxWidth().aspectRatio(0.8f).background(P.raised, shape))
            Small(if (ask) "Amount" else "Amount you sent", weight = FontWeight.Medium)
            Field(text, { text = it }, "0", Modifier.semantics { contentDescription = "Amount" }, KeyboardType.Decimal)
            if (typed != null && typed > whole) Small("Up to ${whole.moneyExact(sum.currency)}, which is what's owed", color = P.owe, lines = 2)
            if (ask && sum.currency == "INR" && upi == null) AddUpi(first)
            if (whatsapp != null) MainButton("Send on WhatsApp", enabled = cents != null, busy = busy) { make { o -> context.startActivity(card(o).setPackage(whatsapp)); done(o.cents) } }
            MainButton(if (whatsapp == null) "Share" else "Other apps", enabled = cents != null && !busy, quiet = whatsapp != null) { others() }
            LinkButton("Copy link", Modifier.align(Alignment.CenterHorizontally), cents != null && !busy) { make { o ->
                context.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("SplitEco", o.request.link)); Haptics.success(); s.say("Link copied"); hide()
            } }
            Small("The link works for 60 days and shows only what's between the two of you.", lines = 3)
        }
    }
}
@Composable private fun AddUpi(first: String) {
    val s = LocalStore.current; var upi by remember { mutableStateOf("") }; var wrong by remember { mutableStateOf(false) }
    fun save() { val u = upi.trim(); if (!isUpi(u)) { Haptics.error(); wrong = true } else s.attempt { s.setUpi(u); Haptics.success() } }
    Small("Add your UPI ID, so $first can pay from the card", weight = FontWeight.Medium, lines = 2)
    Field(upi, { upi = it; wrong = false }, "name@bank", type = KeyboardType.Email, end = if (upi.isBlank()) null else ({ LinkButton("Save") { save() } }), done = ::save)
    Small(if (wrong) "A UPI ID looks like name@bank" else "You can also share without one.", color = if (wrong) P.owe else P.muted, lines = 2)
}

// On their page

/** An open card: shared, opened, then "says they've paid", which waits for you. Nothing clears until you say the money came. */
@OptIn(ExperimentalLayoutApi::class)
@Composable fun RequestPanel(r: PaymentRequest) {
    val s = LocalStore.current; val context = LocalContext.current; val name = s.name(r.personUserId); val first = firstName(name); val (title, text) = r.words(name)
    var busy by remember { mutableStateOf(false) }; var stopping by remember { mutableStateOf(false) }
    fun work(run: suspend () -> Unit) { if (busy) return; busy = true; s.attempt { try { run() } finally { busy = false } } }
    fun confirm() = work {
        val owed = s.people.firstOrNull { it.userId == r.personUserId }?.netBalances?.firstOrNull { it.currency == r.currency }?.amountCents ?: 0
        val paid = s.confirm(r); val left = if (paid == null) 0 else owed - paid.amountCents; Haptics.success()
        s.say(if (paid == null) "This was already settled, so nothing was added" else if (left > 0) "${left.moneyExact(r.currency)} still to come from $first" else "All square with $first")
    }
    Column(Modifier.fillMaxWidth().padding(12.dp, 6.dp).background(P.raised, RoundedCornerShape(22.dp)).padding(16.dp), Arrangement.spacedBy(8.dp)) {
        Column(Modifier.semantics(mergeDescendants = true) {}) { Body(title, weight = FontWeight.SemiBold, lines = 2); Small(text, lines = 4) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (r.state == "said_paid") { Chip("Not yet") { work { s.notYet(r); s.say("$first will see that it hasn't come yet") } }; Chip("Yes, it came", true) { confirm() } }
            else { Chip("See what $first gets") { s.attempt { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${r.link}#see"))) } }; Chip("Stop the link") { stopping = true } }
        }
    }
    if (stopping) Ask("Stop this link?", { stopping = false }, "Stop the link", "$first won't be able to open it any more. Your balance stays as it is.", danger = true) { work { s.stopLink(r) }; null }
}

// Remind everyone

/** Everyone who owes you in a group, each with their own amount. People with an account get a reminder with one tap. The others get a Share button each, because nothing can write to them for you. */
@Composable fun RemindEveryone(group: String, close: () -> Unit) {
    val s = LocalStore.current; val (all, youOwe) = s.owers(group); val told = remember { mutableStateMapOf<String, Reminded>() }
    var busy by remember { mutableStateOf(false) }; var sharing by remember { mutableStateOf<Ower?>(null) }
    LaunchedEffect(s.data.savedAt) { try { s.fetchRequests() } catch (e: CancellationException) { throw e } catch (_: Exception) { } }
    val left = all.filter { it.joined && (told[it.id] == null || told[it.id] == Reminded.Failed) }
    fun note(o: Ower): String {
        if (o.joined) return when (told[o.id]) {
            Reminded.Sent -> "Reminder sent"; Reminded.Already -> "Already reminded in the last hour"; Reminded.Off -> "Has reminders turned off"; Reminded.Failed -> "Not sent. Check your connection and try again."
            null -> if (busy) "Sending…" else "Gets a reminder in SplitEco"
        }
        if (o.ask == null) return "You and ${firstName(o.name)} are even, or you owe more, across your other groups"
        val r = s.requests.firstOrNull { r -> r.personUserId == o.id && r.kind == RequestKind.Ask && o.owes.any { it.currency == r.currency } } ?: return "Not on SplitEco, so send the card"
        return if (r.state == "said_paid") "Says they've paid. Check it on their page." else if (r.openedAt == null) "Shared, not opened yet" else "Shared, and opened"
    }
    Sheet("Remind everyone", close) { _ ->
        Column(Modifier.weight(1f, false).verticalScroll(rememberScrollState())) {
            Small(if (all.isEmpty()) "Nobody owes you here any more." else "Only people who owe you in ${s.group(group)?.name ?: "this group"}. Each one sees just their own amount.", Modifier.padding(22.dp, 4.dp), lines = 3)
            all.forEachIndexed { i, o -> Cell(i, all.size) {
                Avatar(o.id, o.name, 42.dp)
                Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}) { Body(o.name); Small(o.owes.joinToString(" and ") { it.amountCents.moneyExact(it.currency) }, color = P.owed, weight = FontWeight.SemiBold, lines = 2); Small(note(o), color = if (told[o.id] == Reminded.Failed) P.owe else P.muted, lines = 3) }
                if (!o.joined && o.ask != null) Chip("Share") { sharing = o } else if (told[o.id] == Reminded.Sent) Glyph(R.drawable.ic_check, tint = P.owed)
            } }
            if (youOwe.isNotEmpty()) Small("You owe ${nameList(youOwe.map(::firstName))}, so no reminder goes there.", Modifier.padding(28.dp, 10.dp), lines = 3)
        }
        if (left.isNotEmpty() || busy) MainButton("Remind ${nameList(left.map { firstName(it.name) })}", Modifier.padding(20.dp, 12.dp), busy = busy) {
            busy = true; val who = left
            s.attempt { try { who.forEach { told[it.id] = s.remind(it, group) }; if (who.any { told[it.id] == Reminded.Sent }) Haptics.success() } finally { busy = false } }
        } else Spacer(Modifier.height(20.dp))
    }
    sharing?.let { o -> ShareRequest(o.id, o.ask) { sharing = null } }
}
