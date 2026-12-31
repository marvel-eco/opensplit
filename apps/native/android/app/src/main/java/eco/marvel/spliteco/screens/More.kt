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
            val go: (() -> Unit)? = if (n.expenseId != null && n.type != "expense_deleted") ({ nav.go("expense/${n.expenseId}", n.id) }) else if (s.group(n.groupId) != null) ({ nav.go("group/${n.groupId}") })
                // They say they've paid, and nothing is recorded yet: the answer is on their page.
                else if (n.type == "payment_recorded" && n.groupId == null && s.people.any { it.userId == n.actorUserId }) ({ nav.go("person/${n.actorUserId}") }) else null; val new = n.readAt == null
            Cell(i, all.size, if (n.expenseId != null) Modifier.morph("expense/${n.expenseId}/${n.id}", 20.dp) else Modifier, go) {
                Avatar(n.actorUserId ?: "", n.actorName ?: ""); Column(Modifier.weight(1f)) { Body(n.title.tidyAmounts, weight = if (new) FontWeight.Medium else null, lines = 3); Small("${n.body.tidyAmounts} · ${Day.label(Day.date(n.createdAt))}", lines = 3) }
                if (new && s.data.unread > 0) Box(Modifier.size(8.dp).background(P.ink, CircleShape).semantics { contentDescription = "Unread" })
            }
        }
    }
}

@Composable fun SearchPage() {
    val s = LocalStore.current; val nav = LocalNav.current; var text by rememberSaveable { mutableStateOf("") }; val focus = remember { FocusRequester() }; val q = text.trim(); fun hit(x: String) = q.isEmpty() || x.contains(q, true)
    val people = s.people.filter { hit(it.displayName) }; val groups = s.sharedGroups.filter { hit(it.name) }; val expenses = if (q.isEmpty()) emptyList() else s.expenses.filter { hit(it.description) }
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
