package eco.marvel.spliteco.screens

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.focus.*
import androidx.compose.ui.geometry.*
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.util.TimeZone
import kotlin.math.*

@Composable fun ActivityFeed() {
    val s = LocalStore.current; val nav = LocalNav.current
    Page("Activity", root = true) { gate(s, nav, s.data.activity.isEmpty()) {
        s.data.activity.groupBy { Day.date(it.createdAt) }.forEach { (d, list) ->
            item("d-$d") { Heading(Day.heading(d)) }
            cells(list, { it.id }) { i, a ->
                val go: (() -> Unit)? = a.expenseId?.let { e -> { nav.go("expense/$e", "feed-${a.id}") } } ?: a.groupId?.let { g -> { nav.go("group/$g") } }
                Box(Modifier.animateItem()) { Cell(i, list.size, if (a.expenseId != null) Modifier.morph("expense/${a.expenseId}/feed-${a.id}", 20.dp) else Modifier, go) { Happened(a) } }
            }
        }
    } }
}
@Composable private fun RowScope.Happened(a: ActivityItem) {
    val s = LocalStore.current
    fun who(id: String?, name: String?) = if (id == null) name ?: "Someone" else if (id == s.myId) "You" else name?.trim()?.substringBefore(' ') ?: s.first(id)
    val open = s.expense(a.expenseId)?.isOpen == true; val what = a.expenseTitle ?: a.title; val actor = who(a.actorUserId, a.actorName)
    when (a.kind) { "comment" -> Disc(R.drawable.ic_chat_bubble, 38.dp); "settlement" -> Disc(R.drawable.ic_sync_alt, 38.dp); else -> CategoryDisc(a.category ?: Category.General, 38.dp) }
    Column(Modifier.weight(1f)) {
        Body(when (a.kind) {
            "settlement" -> if (a.toUserId == null) a.title else "${who(a.fromUserId, a.fromName)} paid ${who(a.toUserId, a.toName).let { if (it == "You") "you" else it }}"
            "comment" -> "$actor commented on $what"
            else -> if (open) "$actor started an open split" else "$actor added $what"
        }, lines = 2)
        Small(when (a.kind) { "comment" -> "“${a.subtitle}”"; "settlement" -> a.groupName ?: "Payment"; else -> if (open) listOfNotNull(what, a.groupName).joinToString(" · ") else a.groupName ?: "Just you" })
    }
    val c = a.currency; val n = a.amountCents; val net = a.myNetCents ?: 0
    if (c != null && n != null && a.kind != "comment") when {
        a.kind == "settlement" -> RowMoney(n, c, if (a.fromUserId == s.myId) "you paid" else if (a.toUserId == s.myId) "you received" else null, P.ink)
        net != 0L -> RowMoney(net, c, if (net > 0) "you get" else "your share")
        else -> RowMoney(n, c, null, P.muted)
    }
}

@Composable fun NotificationsPage() {
    val s = LocalStore.current; val nav = LocalNav.current; val all = s.data.notifications
    DisposableEffect(Unit) { onDispose { s.markRead() } }
    Page("Notifications") {
        if (all.isEmpty()) item { EmptyNote("Nothing new", "You'll hear when someone adds an expense with you in it, pays you or comments.") }
        cells(all, { it.id }) { i, n ->
            val go: (() -> Unit)? = if (n.expenseId != null && n.type != "expense_deleted") ({ nav.go("expense/${n.expenseId}", n.id) }) else if (s.group(n.groupId) != null) ({ nav.go("group/${n.groupId}") }) else null; val new = n.readAt == null
            Cell(i, all.size, if (n.expenseId != null) Modifier.morph("expense/${n.expenseId}/${n.id}", 20.dp) else Modifier, go) {
                Avatar(n.actorUserId ?: "", n.actorName ?: ""); Column(Modifier.weight(1f)) { Body(n.title.tidyAmounts, weight = if (new) FontWeight.Medium else null, lines = 3); Small("${n.body.tidyAmounts} · ${Day.label(Day.date(n.createdAt))}", lines = 3) }
                if (new && s.data.unread > 0) Box(Modifier.size(8.dp).background(P.ink, CircleShape).semantics { contentDescription = "Unread" })
            }
        }
    }
}

@Composable fun SearchPage() {
    val s = LocalStore.current; val nav = LocalNav.current; var text by rememberSaveable { mutableStateOf("") }; val focus = remember { FocusRequester() }; val q = text.trim(); fun hit(x: String) = q.isEmpty() || x.contains(q, true)
    val people = s.people.filter { hit(it.displayName) }; val groups = s.sharedGroups.filter { hit(it.name) }; val expenses = if (q.isEmpty()) emptyList() else s.data.expenses.filter { hit(it.description) }
    LaunchedEffect(Unit) { if (text.isEmpty()) runCatching { focus.requestFocus() } }
    Page("Search", pulls = false, modifier = Modifier.imePadding(), bar = {
        Row(Modifier.fillMaxWidth().background(P.card).statusBarsPadding().heightIn(min = 64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            RoundButton(R.drawable.ic_arrow_back, "Back") { nav.back() }
            BasicTextField(text, { text = it }, Modifier.weight(1f).focusRequester(focus).semantics { contentDescription = "Search friends, groups, expenses" }, singleLine = true, cursorBrush = SolidColor(P.ink), textStyle = MaterialTheme.typography.bodyLarge.copy(P.ink), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search)) { f -> Box(contentAlignment = Alignment.CenterStart) { if (text.isEmpty()) Body("Search friends, groups, expenses", Modifier.clearAndSetSemantics { }, P.muted); f() } }
            if (text.isNotEmpty()) RoundButton(R.drawable.ic_close, "Clear") { text = "" }
        }
    }) {
        if (people.isNotEmpty()) { item("f") { Heading("Friends") }; cells(people, { it.userId }) { i, f -> Cell(i, people.size, onClick = { nav.go("person/${f.userId}") }) { Avatar(f.userId, f.displayName, 40.dp); Two(f.displayName, null) } } }
        if (groups.isNotEmpty()) { item("g") { Heading("Groups") }; cells(groups, { it.id }) { i, g -> Cell(i, groups.size, onClick = { nav.go("group/${g.id}") }) { GroupTile(g.type, 40.dp); Two(g.name, null) } } }
        if (expenses.isNotEmpty()) { item("e") { Heading("Expenses") }; cells(expenses, { it.id }) { i, e -> Cell(i, expenses.size, Modifier.morph("expense/${e.id}/search", 20.dp), { nav.go("expense/${e.id}", "search") }) { CategoryDisc(e.category, 40.dp); Two(e.description, s.group(e.groupId)?.name); Body(e.amountCents.moneyShort(e.currency)) } } }
        if (people.isEmpty() && groups.isEmpty() && expenses.isEmpty()) item { EmptyNote("No matches", "Try a name, a group or what it was for.") }
    }
}

@Composable fun InsightsPage() {
    val s = LocalStore.current; val currency = s.standing?.currency ?: Currency.preferred; var range by rememberSaveable { mutableStateOf(SpendRange.M1) }; var slice by remember(range) { mutableStateOf<Category?>(null) }
    val l = rememberLoad(range, currency) { s.api.get<InsightsR>("/splits/insights", mapOf("range" to range.label, "currency" to currency, "tz" to "${TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000}", "personal" to "1")).insights }
    fun pick(c: Category) { Haptics.tick(); slice = if (slice == c) null else c }
    Page("Insights", pulls = false) {
        item("title") { Small(listOf("Your share, last 30 days", "Your share, last 3 months", "Your share, last 6 months", "Your share, last 12 months", "Your share, all time")[range.ordinal], Modifier.fillMaxWidth().padding(16.dp, 8.dp), weight = FontWeight.Medium, align = androidx.compose.ui.text.style.TextAlign.Center) }
        loaded(l) { d ->
            if (d.count == 0) item("none") { EmptyNote("Nothing spent here", "Try a longer range.") } else {
                item("ring") { Box(Modifier.fillMaxWidth().padding(vertical = 8.dp), Alignment.Center) { Ring(d, slice, ::pick); val on = d.categories.firstOrNull { it.category == slice }; val c = on?.cents ?: d.totalCents
                    Column(Modifier.widthIn(max = 160.dp), horizontalAlignment = Alignment.CenterHorizontally) { Small(on?.category?.label ?: "Total"); Rolling(c.moneyWhole(currency), c, MaterialTheme.typography.headlineSmall.copy(fontSize = 26.sp), P.ink) } } }
                cells(d.categories, { it.category }) { i, c -> Cell(i, d.categories.size, Modifier.semantics { selected = slice == c.category }, { pick(c.category) }) { CategoryDisc(c.category, 38.dp); Two(c.category.label, "${(c.cents * 100.0 / max(d.totalCents, 1)).roundToInt()}% of your share"); Body(c.cents.moneyWhole(currency), weight = FontWeight.SemiBold) } }
            }
        }
        item("range") { Segments(SpendRange.entries, range, { it.label }, Modifier.padding(16.dp)) { range = it } }
    }
}
/** 236 across; a tapped slice grows and the rest step back. */
@Composable private fun Ring(d: Insights, on: Category?, pick: (Category) -> Unit) {
    val total = max(d.categories.sumOf { it.cents }, 1).toFloat(); val slices = d.categories.map { Triple(it.category, it.cents / total * 360, it.category.color()) }
    val grown = slices.map { (c, _, _) -> animateFloatAsState(if (on == c) 1f else 0f, Motion.menu(), label = "slice") }; val dim = slices.map { (c, _, _) -> animateFloatAsState(if (on == null || on == c) 1f else 0.35f, Motion.fade(), label = "dim") }
    Canvas(Modifier.size(236.dp).clearAndSetSemantics { }.pointerInput(d) { detectTapGestures { p ->
        val x = p.x - size.width / 2; val y = p.y - size.height / 2; if (hypot(x, y) < size.width * 0.28f) return@detectTapGestures
        val a = (Math.toDegrees(atan2(y, x).toDouble()).toFloat() + 450) % 360; var run = 0f; slices.firstOrNull { run += it.second; a <= run }?.let { pick(it.first) }
    } }) {
        val gap = if (slices.size > 1) 1.6f else 0f; var at = -90f
        slices.forEachIndexed { i, (_, sweep, colour) -> val w = (26 + 8 * grown[i].value).dp.toPx(); val r = size.width / 2 - 17.dp.toPx()
            drawArc(colour.copy(alpha = dim[i].value.coerceIn(0f, 1f)), at + gap / 2, (sweep - gap).coerceAtLeast(0.6f), false, Offset(center.x - r, center.y - r), Size(r * 2, r * 2), style = Stroke(w)); at += sweep }
    }
}
