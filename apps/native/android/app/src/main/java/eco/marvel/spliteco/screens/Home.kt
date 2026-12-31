package eco.marvel.spliteco.screens

import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.YearMonth
import kotlin.math.roundToInt

/** Where you stand, what you have spent, and who it is with. */
@Composable fun Home() {
    val s = LocalStore.current; val nav = LocalNav.current
    Page("SplitEco", root = true, brand = true, actions = {
        RoundButton(R.drawable.ic_donut_small, "Insights") { nav.go("insights") }
        RoundButton(R.drawable.ic_notifications, if (s.data.unread > 0) "Notifications, ${s.data.unread} unread" else "Notifications", badge = s.data.unread > 0) { nav.go("notifications") }
        RoundButton(R.drawable.ic_search, "Search") { nav.go("search") }
    }) { gate(s, nav, s.expenses.isEmpty() && s.sharedGroups.isEmpty() && s.people.isEmpty(), home = true) {
        item("standing") { Standing() }
        item("spending") { Spending() }
        if (s.people.isNotEmpty()) {
            item("friends") { Heading("Friends", Modifier.padding(top = 8.dp)) }
            cells(s.people, { it.userId }) { i, f -> Cell(i, s.people.size, Modifier.animateItem(), { nav.go("person/${f.userId}") }) { Avatar(f.userId, f.displayName); Two(f.displayName, null); Owing(f.netBalances?.lead) } }
        }
    } }
}

@Composable private fun Standing() {
    val s = LocalStore.current; val nav = LocalNav.current; val all = s.overall.filter { it.amountCents != 0L }; val lead = all.lead; val cents = lead?.amountCents ?: 0
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp).semantics(mergeDescendants = true) { customActions = listOf(CustomAccessibilityAction("Quick look at Insights") { nav.peek.settle(true); true }) }, Arrangement.spacedBy(3.dp)) {
        Small(if (cents == 0L) "Balance" else if (cents > 0) "You're owed" else "You owe")
        Rolling(if (lead == null) "All square" else cents.moneyExact(lead.currency), cents, MaterialTheme.typography.displayMedium, if (cents == 0L) P.ink else P.money(cents))
        all.filter { it.currency != lead?.currency }.forEach { Small("${if (it.amountCents > 0) "You're also owed" else "You also owe"} ${it.amountCents.moneyExact(it.currency)}", color = P.money(it.amountCents)) }
        val nets = s.people.mapNotNull { it.netBalances?.lead?.amountCents }.filter { it != 0L }; val up = nets.count { it > 0 }; val down = nets.size - up
        Small(listOfNotNull(if (up == 0) null else "$up ${if (up == 1) "person owes" else "people owe"} you", if (down == 0) null else "you owe $down ${if (down == 1) "person" else "people"}")
            .joinToString(" · ").replaceFirstChar(Char::uppercase).ifEmpty { "You're settled up with everyone." }, lines = 2)
    }
}

@Composable private fun Spending() {
    val s = LocalStore.current; val currency = s.standing?.currency ?: Currency.preferred
    var range by rememberSaveable { mutableStateOf(SpendRange.M1) }; var picked by remember { mutableStateOf<Int?>(null) }
    val rows = remember(s.counted, currency) { spendRows(s.counted, s.myId, currency) }; val points = remember(rows, range) { spendSeries(rows, range) }
    val i = (picked ?: points.lastIndex).coerceAtMost(points.lastIndex); val now = points[i]; val month = range == SpendRange.M1
    Column(Modifier.padding(top = 14.dp)) {
        Column(Modifier.padding(horizontal = 16.dp).semantics(mergeDescendants = true) {}) {
            Small(if (!month) "Your share in ${now.label}" else if (picked == null) "Your share, last 30 days" else "Your share, ${points[0].label} to ${now.label}")
            Rolling(now.cents.moneyWhole(currency), now.cents, MaterialTheme.typography.headlineSmall, P.ink)
        }
        Graph(points, !month, i, { "${now.label}, ${now.cents.moneyWhole(currency)}" }) { n -> if (n != i) { Haptics.point(); picked = n.takeIf { it != points.lastIndex } } }
        Segments(SpendRange.entries, range, { it.label }, Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) { range = it; picked = null }
        // Over the whole range: 1M's last point already is, months are added up.
        val count = if (month) points.last().count else points.sumOf { it.count }; val total = if (month) points.last().cents else points.sumOf { it.cents }
        val from = "${YearMonth.now().minusMonths(points.size - 1L)}"
        val top = if (month) points.last().top else topCategory(rows.filter { it.day >= from })
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp).fillMaxWidth().background(P.card, RoundedCornerShape(22.dp)).padding(vertical = 13.dp)) {
            Figure("$count", if (count == 1) "expense" else "expenses"); Figure(if (count == 0) "–" else (total / count).moneyWhole(currency), "avg share"); Figure(top?.label ?: "–", "top spend")
        }
    }
}
@Composable private fun RowScope.Figure(value: String, label: String) = Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, horizontalAlignment = Alignment.CenterHorizontally) { Body(value, weight = FontWeight.SemiBold); Small(label) }

/** Your spending, edge to edge. Run a finger along it to read any point. */
@Composable private fun Graph(points: List<SpendPoint>, smooth: Boolean, at: Int, said: () -> String, pick: (Int) -> Unit) {
    val choose by rememberUpdatedState(pick); val ink = P.ink; val page = P.page; val strong = P.strong; val n = points.lastIndex.coerceAtLeast(1)
    Canvas(Modifier.fillMaxWidth().padding(top = 8.dp).height(132.dp)
        .pointerInput(points) { fun to(x: Float) = choose(((x - 14.dp.toPx()) / (size.width - 28.dp.toPx()) * n).roundToInt().coerceIn(0, points.lastIndex))
            detectHorizontalDragGestures(onDragStart = { to(it.x) }) { c, _ -> c.consume(); to(c.position.x) } }
        .pointerInput(points) { detectTapGestures { choose(((it.x - 14.dp.toPx()) / (size.width - 28.dp.toPx()) * n).roundToInt().coerceIn(0, points.lastIndex)) } }
        .semantics { contentDescription = "Your share over time"; stateDescription = said(); setProgress { v -> choose(v.roundToInt().coerceIn(0, points.lastIndex)); true }; progressBarRangeInfo = ProgressBarRangeInfo(at.toFloat(), 0f..n.toFloat(), (n - 1).coerceAtLeast(0)) }) {
        val inset = 14.dp.toPx(); val top = points.maxOf { it.cents }.coerceAtLeast(1) * 1.12f
        fun x(i: Int) = inset + i.toFloat() / n * (size.width - inset * 2)
        fun y(i: Int) = 8.dp.toPx() + (size.height - 12.dp.toPx()) * (1 - points[i].cents / top)
        val line = Path().apply { moveTo(x(0), y(0)); for (i in 1..points.lastIndex) if (smooth) { val m = (x(i - 1) + x(i)) / 2; cubicTo(m, y(i - 1), m, y(i), x(i), y(i)) } else lineTo(x(i), y(i)) }
        drawPath(Path().apply { addPath(line); lineTo(x(points.lastIndex), size.height); lineTo(x(0), size.height); close() }, ink.copy(alpha = 0.07f))
        drawPath(line, ink, style = Stroke(2.6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        val p = Offset(x(at), y(at))
        drawLine(strong, p, Offset(p.x, size.height), 1.5.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 4.dp.toPx())))
        drawCircle(page, 10.dp.toPx(), p); drawCircle(ink, 7.dp.toPx(), p)
    }
}
