package eco.marvel.spliteco.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.util.Locale
import java.util.UUID
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlinx.coroutines.delay

/** Pick a balance if there are several, say how it was paid, and the coin closes. */
@Composable fun SettleUp(asked: Asked, close: () -> Unit) = Sheet("Settle up", close) { hide ->
    val s = LocalStore.current; var picked by remember { mutableStateOf<Settling?>(null) }
    val l = rememberLoad(asked) {
        val all = if (asked.group != null) s.api.get<GroupBalances>("/splits/groups/${asked.group}/balances").transfers.filter { it.fromUserId == s.myId || it.toUserId == s.myId }.map { Settling(asked.group, it.fromUserId, it.toUserId, it.currency, it.amountCents) }
        else s.people.flatMap { f -> f.netBalances.orEmpty().filter { it.amountCents != 0L }.map { m -> val owe = m.amountCents < 0; Settling(f.sharedGroupIds?.firstOrNull(), if (owe) s.myId else f.userId, if (owe) f.userId else s.myId, m.currency, abs(m.amountCents)) } }
        // What you owe comes first.
        all.filter { asked.person == null || it.from == asked.person || it.to == asked.person }.sortedWith(compareBy({ if (it.from == s.myId) 0 else 1 }, { -it.cents })).also { if (it.size == 1) picked = it[0] }
    }
    AnimatedContent(picked, Modifier.fillMaxWidth(), label = "settle", transitionSpec = { (slideInHorizontally(Motion.page()) { it / 4 } + fadeIn(Motion.fade())) togetherWith fadeOut(Motion.fade()) }) { p ->
        val all = l.value
        if (p != null) Pay(p, s.group(asked.group)?.name, hide)
        else if (l.failed) EmptyNote("Couldn't load this", "Check your connection, then try again.", "Try again") { l.again() }
        else if (all == null) Box(Modifier.fillMaxWidth().height(260.dp), Alignment.Center) { CircularProgressIndicator(color = P.ink) }
        else if (all.isEmpty()) EmptyNote(if (asked.person == null) "Everyone is settled up" else "You're already settled up", "There's nothing to pay here.")
        else Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 20.dp)) {
            Small("Pick a balance", Modifier.padding(22.dp, 4.dp))
            all.forEach { x -> val owe = x.from == s.myId; val o = if (owe) x.to else x.from; Cell(1, 3, onClick = { picked = x }) { Avatar(o, s.name(o), 44.dp); Two(s.name(o), null); Owing(Money(x.currency, if (owe) -x.cents else x.cents)) } }
        }
    }
}

@Composable private fun Pay(x: Settling, place: String?, hide: () -> Unit) {
    val s = LocalStore.current; val context = LocalContext.current; val iPay = x.from == s.myId; val other = if (iPay) x.to else x.from; val upi = if (iPay && x.currency == "INR") s.data.handles[other] else null
    var amount by remember { mutableStateOf(Amount.text(x.cents)) }; var method by remember { mutableStateOf(if (iPay && x.currency == "INR") "upi" else "cash") }; var key by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var typing by remember { mutableStateOf(false) }; var opened by remember { mutableStateOf(false) }; var busy by remember { mutableStateOf(false) }; var done by remember { mutableStateOf(false) }
    val cents = Amount.cents(amount); val left = x.cents - cents; val first = s.first(other)

    fun record() { if (busy || cents <= 0) return; busy = true; s.scope.let { _ -> s.attempt({ busy = false; if (!s.offline) key = UUID.randomUUID().toString() }) { s.settle(x.group, x.from, x.to, x.currency, cents, method, key); done = true } } }
    fun pay() {
        val u = Uri.Builder().scheme("upi").authority("pay").appendQueryParameter("pa", upi).appendQueryParameter("pn", s.name(other).take(40)).appendQueryParameter("am", String.format(Locale.US, "%.2f", cents / 100.0)).appendQueryParameter("cu", "INR").appendQueryParameter("tn", "SplitEco settle up").build()
        val i = Intent(Intent.ACTION_VIEW, u)
        if (i.resolveActivity(context.packageManager) == null) s.say(ApiError("no_upi", "No UPI app found on this phone. Pay another way, then record it here.", 1)) else { context.startActivity(Intent.createChooser(i, "Pay with")); opened = true }
    }

    AnimatedContent(done, label = "paid", transitionSpec = { (scaleIn(Motion.menu(), 0.6f) + fadeIn(Motion.fade())) togetherWith fadeOut(Motion.fade()) }) { closed ->
        if (closed) Closing(if (left <= 0) "All square with $first" else "Recorded", if (left <= 0) "Nobody owes anybody here." else "${left.moneyExact(x.currency)} still to go.") { hide(); s.refreshSoon(0) }
        else Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Face(x.from); Flow(Modifier.weight(1f).height(14.dp).offset(y = (-13).dp)); Face(x.to) }
            Small(if (iPay) "You pay $first" else "$first pays you", Modifier.padding(top = 10.dp))
            Box(Modifier.clip(RoundedCornerShape(18.dp)).clickable(onClickLabel = "Change the amount") { typing = true }.padding(horizontal = 12.dp)) { Rolling(cents.moneyExact(x.currency), cents, MaterialTheme.typography.displayMedium.copy(fontSize = 52.sp, lineHeight = 60.sp), P.ink) }
            Small(if (left == 0L) "Settles everything with $first" + (place?.let { " in $it" } ?: "") else if (left > 0) "${left.moneyExact(x.currency)} will be left" else "${left.moneyExact(x.currency)} more than is owed", color = if (left == 0L) P.owed else P.muted, weight = FontWeight.Medium, lines = 2, align = TextAlign.Center)
            Segments(listOf("upi", "cash"), method, { if (it == "upi") "UPI" else "Cash" }, Modifier.padding(vertical = 14.dp)) { method = it }
            if (opened) Small("Paid? Record it to mark it settled.", Modifier.padding(bottom = 12.dp))
            if (upi != null && method == "upi" && !opened) { MainButton("Pay ${cents.moneyExact(x.currency)} with UPI", enabled = cents > 0) { pay() }; LinkButton("Already paid? Just record it", enabled = !busy) { record() } }
            else { MainButton("Record ${cents.moneyExact(x.currency)}", enabled = cents > 0, busy = busy) { record() }; if (iPay && method == "upi" && upi == null) Small("$first hasn't added a UPI ID yet.", Modifier.padding(top = 10.dp)) }
        }
    }
    if (typing) Ask("How much?", { typing = false }, "Set", start = amount, hint = "0", type = KeyboardType.Decimal) { t -> val c = Amount.cents(t.replace(',', '.')); if (c > 0) { amount = Amount.text(c); null } else "Type an amount first" }
}
@Composable private fun Face(id: String) { val s = LocalStore.current; Column(Modifier.widthIn(min = 64.dp), Arrangement.spacedBy(6.dp), Alignment.CenterHorizontally) { Avatar(id, s.name(id), 64.dp); Small(s.first(id), color = P.ink, weight = FontWeight.Medium) } }

/** The coin's halves close into a whole one: nobody owes anybody. */
@Composable private fun Closing(title: String, note: String, over: () -> Unit) {
    val gap = remember { Animatable(1f) }; val size = remember { Animatable(1f) }
    LaunchedEffect(Unit) {
        delay(330)
        gap.animateTo(0f, tween(if (Motion.still) 0 else 430, easing = CubicBezierEasing(0.3f, 1.35f, 0.5f, 1f)))
        Haptics.success(); size.snapTo(1.09f); size.animateTo(1f, Motion.menu())
        delay(1500); over()
    }
    Column(Modifier.fillMaxWidth().padding(20.dp, 24.dp, 20.dp, 40.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }, Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally) {
        BrandCoin(132.dp, Modifier.padding(vertical = 26.dp).graphicsLayer { scaleX = size.value; scaleY = size.value }) { gap.value }
        Text(title, color = P.ink, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center); Small(note, lines = 2, align = TextAlign.Center)
    }
}
/** Dots running from the one who pays to the one who is paid. */
@Composable private fun Flow(modifier: Modifier) {
    val still = Motion.still; val t = if (still) null else rememberInfiniteTransition(label = "flow").animateFloat(0f, 1f, infiniteRepeatable(tween(1800, easing = LinearEasing)), label = "flow"); val ink = P.ink
    Canvas(modifier) { repeat(4) { i -> val p = if (t == null) (i + 0.5f) / 4 else (t.value + i / 4f) % 1f; drawCircle(ink.copy(alpha = sin(p * PI).toFloat() * 0.8f + 0.1f), 4.dp.toPx(), Offset(4.dp.toPx() + p * (size.width - 8.dp.toPx()), size.height / 2)) } }
}
