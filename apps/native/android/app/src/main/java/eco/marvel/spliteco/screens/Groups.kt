package eco.marvel.spliteco.screens

import android.content.Intent
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.*
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

fun share(c: android.content.Context, text: String) = c.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
@Composable private fun lined(before: String, m: Money, exact: Boolean = false, after: String = "", bold: Boolean = true) = buildAnnotatedString {
    append(before); withStyle(SpanStyle(P.money(m.amountCents), fontWeight = if (bold) FontWeight.Bold else null)) { append(if (exact) m.amountCents.moneyExact(m.currency) else m.amountCents.moneyShort(m.currency)) }; append(after)
}

@Composable fun Groups() {
    val s = LocalStore.current; val nav = LocalNav.current; var filter by rememberSaveable { mutableIntStateOf(0) }
    val shown = s.sharedGroups.filter { g -> val c = s.balance(g.id)?.amountCents ?: 0; filter == 0 || if (filter == 1) c > 0 else c < 0 }
    Page("Groups", root = true, actions = { RoundButton(R.drawable.ic_add, "Create group") { nav.go("newgroup") } }) { gate(s, nav, s.sharedGroups.isEmpty()) {
        item("chips") { ChipRow { listOf("All", "You're owed", "You owe").forEachIndexed { i, t -> Chip(t, filter == i, chosen = filter == i) { if (filter != i) { Haptics.tick(); filter = i } } } } }
        cells(shown, { it.id }) { i, g -> Cell(i, shown.size, Modifier.animateItem(), { nav.go("group/${g.id}", "list") }) {
            GroupTile(g.type, 50.dp)
            Column(Modifier.weight(1f)) {
                Body(g.name)
                val m = s.balance(g.id)
                if (m == null) Small("settled up") else {
                    Text(buildAnnotatedString { append(if (m.amountCents > 0) "you are owed " else "you owe "); withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(m.amountCents.moneyShort(m.currency)) } }, color = P.money(m.amountCents), style = MaterialTheme.typography.bodyMedium.merge(Digits))
                    s.pairs(g.id).take(2).forEach { (id, p) -> Text(lined(if (p.amountCents > 0) "${s.first(id)} owes you " else "You owe ${s.first(id)} ", p, bold = false), color = P.muted, style = MaterialTheme.typography.bodySmall.merge(Digits), maxLines = 1) }
                }
            }
        } }
        if (shown.isEmpty()) item { Small("No groups here.", Modifier.fillMaxWidth().padding(vertical = 40.dp), align = TextAlign.Center) }
    } }
}

/** An expense in a list: swipe right to add it again, left to delete, hold for everything. One that is still being saved says so, and can't be opened yet. */
@OptIn(ExperimentalFoundationApi::class)
@Composable fun FeedRow(e: Expense, from: String, i: Int, n: Int, modifier: Modifier = Modifier, other: String? = null) {
    val s = LocalStore.current; val nav = LocalNav.current; var menu by remember { mutableStateOf(false) }
    val sent = s.sending(e.id); val new = sent != null && !sent.change && sent.saved == null; val stuck = sent != null && sent.state != SendState.Saving
    fun delete() { Haptics.delete(); if (new) s.outbox.discard(sent!!.id) else s.delete(e) }
    val glow = remember { androidx.compose.animation.core.Animatable(0f) }
    LaunchedEffect(s.fresh) { if (s.fresh == e.id) { glow.snapTo(1f); delay(700); glow.animateTo(0f, androidx.compose.animation.core.tween(1100)); if (s.fresh == e.id) s.fresh = null } }
    DisposableEffect(e.id) { s.onScreen += e.id; onDispose { s.onScreen -= e.id } }
    Box(modifier) {
        SwipeRow(cellShape(i, n), if (e.isOpen || new) null else ({ nav.add("again", e.id) }), ::delete, Modifier.morph("expense/${e.id}/$from", 20.dp)) {
            Column(Modifier.fillMaxWidth().background(P.owed.copy(alpha = 0.16f * glow.value))) {
                Row(Modifier.fillMaxWidth().then(if (new) Modifier else Modifier.combinedClickable(onLongClickLabel = "More", onLongClick = { menu = true }) { nav.go("expense/${e.id}", from) })
                    .heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { ExpenseLine(e, other, sent, e.id in s.ticked) }
                AnimatedVisibility(stuck, enter = expandVertically(Motion.page()) + fadeIn(Motion.fade()), exit = shrinkVertically(Motion.page()) + fadeOut(Motion.fade())) { sent?.let { x ->
                    Row(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 8.dp).horizontalScroll(rememberScrollState()), Arrangement.spacedBy(8.dp)) {
                        // What the server refused would be refused again as it is.
                        if (x.state == SendState.Waiting) Chip("Try again", true) { Haptics.tick(); s.outbox.retry(x.id) }
                        if (x.saved == null) { Chip("Open it", x.state == SendState.Refused) { nav.add("unsent", x.id) }; Chip("Discard") { Haptics.delete(); s.outbox.discard(x.id) } }
                    }
                } }
            }
        }
        Menu(menu, { menu = false }, DpOffset(60.dp, 0.dp)) {
            MenuRow("Open", R.drawable.ic_description) { menu = false; nav.go("expense/${e.id}", from) }
            MenuRow("Edit", R.drawable.ic_edit) { menu = false; nav.add("edit", e.id) }
            MenuRow("Add again", R.drawable.ic_repeat) { menu = false; nav.add("again", e.id) }
            MenuRow("Delete", R.drawable.ic_delete, danger = true) { menu = false; delete() }
        }
    }
}

/** Expenses and payments, newest first, under their months. What this phone is still saving is among them. */
fun LazyListScope.feed(s: Store, expenses: List<Expense>, payments: List<Settlement>, from: String, other: String? = null) {
    val year = java.time.LocalDate.now().year
    Entry.sorted(expenses, payments).groupBy { java.time.YearMonth.from(it.day) }.forEach { (m, list) ->
        item("m-$m") { Heading(m.format(DateTimeFormatter.ofPattern(if (m.year == year) "MMMM" else "MMMM yyyy")), Modifier.animateItem()) }
        cells(list, { it.id }) { i, x -> when (x) {
            is Entry.Spent -> FeedRow(x.e, from, i, list.size, Modifier.animateItem(), other)
            is Entry.Paid -> Cell(i, list.size, Modifier.animateItem()) {
                DateColumn(x.day); Box(Modifier.size(42.dp).background(P.raised, CircleShape), Alignment.Center) { BrandCoin(24.dp) { 0f } }
                Two("${s.first(x.s.fromUserId)} paid ${if (x.s.toUserId == s.myId) "you" else s.first(x.s.toUserId)}", "Settled up"); Body(x.s.amountCents.moneyShort(x.s.currency), weight = FontWeight.SemiBold)
            }
        } }
    }
    if (expenses.isEmpty() && payments.isEmpty()) item("none") { EmptyNote("No expenses yet", "Add the first one. It takes about ten seconds.") }
}

/** The picture, name and balance at the top of a group or a person. */
@Composable private fun Head(name: String, picture: @Composable () -> Unit, lines: List<AnnotatedString>) = Row(Modifier.fillMaxWidth().padding(16.dp, 8.dp).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(14.dp)) {
    picture()
    Column { Text(name, color = P.ink, style = MaterialTheme.typography.headlineMedium); lines.forEach { Text(it, color = P.ink, style = MaterialTheme.typography.bodyLarge.merge(Digits)) } }
}

@Composable fun Personal() {
    val s = LocalStore.current; val nav = LocalNav.current; val id = s.personal?.id
    val list = s.expenses.filter { it.groupId != null && it.groupId == id }
    Page("Personal", root = true) { gate(s, nav, false) {
        val month = java.time.LocalDate.now(); val cur = list.firstOrNull()?.currency ?: Currency.preferred
        val spent = list.filter { it.currency == cur && it.expenseDate.startsWith("$month".take(7)) }.sumOf { it.amountCents }
        item("note") { Small("Only you see these. ${spent.moneyWhole(cur)} in ${month.format(DateTimeFormatter.ofPattern("MMMM"))}", Modifier.padding(16.dp, 4.dp), lines = 2) }
        feed(s, list, emptyList(), "personal")
    } }
}
@Composable fun AllExpenses() { val s = LocalStore.current; val nav = LocalNav.current; Page("All expenses") { gate(s, nav, s.expenses.isEmpty()) { feed(s, s.expenses, s.data.settlements, "all") } } }

@Composable fun GroupPage(id: String) {
    val s = LocalStore.current; val nav = LocalNav.current
    val g = s.group(id) ?: return Page("Group") { item { EmptyNote("This group isn't here any more", "It may have been deleted, or you may have left it.") } }
    val list = s.expenses.filter { it.groupId == id }; val open = list.filter { it.isOpen }; val b = s.balances(id); var reminding by remember { mutableStateOf(false) }
    Page("", actions = { RoundButton(R.drawable.ic_settings, "Group settings") { nav.go("group-settings/$id") } }) {
        item("head") { Head(g.name, { GroupTile(g.type, 56.dp) }, if (b.isEmpty()) listOf(AnnotatedString("You are all settled up in this group.")) else b.map { lined(if (it.amountCents > 0) "You are owed " else "You owe ", it, true, " overall") }) }
        item("chips") { ChipRow {
            Chip("Settle up", true) { nav.settle = Asked(id, null) }
            open.firstOrNull()?.let { Chip("Open split (${open.size})", live = true) { nav.go("expense/${it.id}", "group") } }
            if (s.owers(id).first.isNotEmpty()) Chip("Remind everyone") { reminding = true }
            Chip("Balances") { nav.go("balances/$id") }; Chip("Events") { nav.go("events/$id") }; Chip("Insights") { nav.go("insights?group=$id") }
            Chip("${g.members.size}", icon = R.drawable.ic_group) { nav.go("group-settings/$id") }
        } }
        feed(s, list, s.data.settlements.filter { it.groupId == id }, "group")
    }
    if (reminding) RemindEveryone(id) { reminding = false }
}

@Composable fun BalancesPage(id: String) {
    val s = LocalStore.current; val l = rememberLoad(id, s.data.savedAt) { s.api.get<GroupBalances>("/splits/groups/$id/balances").transfers }; val nav = LocalNav.current
    Page("Balances", onRefresh = { l.again() }) { loaded(l) { all ->
        if (all.isEmpty()) item { EmptyNote("Everyone is settled up", "There's nothing to pay here.") }
        itemsIndexed(all) { i, t -> Cell(i, all.size, onClick = if (t.fromUserId == s.myId || t.toUserId == s.myId) ({ nav.settle = Asked(id, if (t.fromUserId == s.myId) t.toUserId else t.fromUserId) }) else null) {
            Avatar(t.fromUserId, s.name(t.fromUserId)); Two("${s.first(t.fromUserId)} ${if (t.fromUserId == s.myId) "owe" else "owes"} ${if (t.toUserId == s.myId) "you" else s.first(t.toUserId)}", null)
            Body(t.amountCents.moneyExact(t.currency), color = if (t.toUserId == s.myId) P.owed else if (t.fromUserId == s.myId) P.owe else P.ink, weight = FontWeight.SemiBold)
        } }
        s.group(id)?.takeIf { it.simplifyDebts }?.let { item { Small("Debts are simplified, so the group settles in fewer payments.", Modifier.padding(28.dp, 12.dp), lines = 3) } }
    } }
}

@Composable fun PersonPage(id: String) {
    val s = LocalStore.current; val nav = LocalNav.current; val f = s.people.firstOrNull { it.userId == id }; val nets = f?.netBalances.orEmpty().filter { it.amountCents != 0L }; val first = s.first(id)
    val shared = s.sharedGroups.filter { g -> g.members.any { it.userId == id } }; val owed = nets.lead?.takeIf { it.amountCents > 0 }
    var asking by remember { mutableStateOf(false) }; var sharing by remember { mutableStateOf(false) }; val joined = id.startsWith("usr_")
    if (!joined) LaunchedEffect(id, s.data.savedAt) { runCatching { s.fetchRequests() } }
    // The lists on this phone hold the newest hundred, so the rest of what you share is asked for.
    var all by remember(id) { mutableStateOf(s.expenses.size < 100) }
    LaunchedEffect(id, s.data.savedAt) { if (runCatching { s.fetchWith(id) }.isSuccess) all = true }
    val between = s.with(id); val paid = s.data.settlements.filter { it.isBetween(id, s.myId) }; val loose = withoutGroup(between, paid, s.myId, id)
    Page("", actions = { if (s.data.addedFriends.any { it.userId == id }) RoundButton(R.drawable.ic_settings, "Friend settings") { nav.go("person-settings/$id") } }) {
        item("head") { Head(s.name(id), { Avatar(id, s.name(id), 56.dp) }, if (nets.isEmpty()) listOf(AnnotatedString("You are all settled up.")) else nets.map { lined(if (it.amountCents > 0) "$first owes you " else "You owe $first ", it, true, " overall") }) }
        if (nets.isNotEmpty()) item("chips") { ChipRow {
            Chip("Settle up", true) { nav.settle = Asked(null, id) }
            if (!joined) Chip("Share") { sharing = true }
            else if (owed != null) Chip("Remind") { if (!asking) { asking = true; s.attempt { try { s.say(if (s.remind(id, owed)) "Reminder sent to $first" else "$first isn't getting reminders") } finally { asking = false } } } }
        } }
        s.requests.filter { it.personUserId == id }.forEach { r -> item("request-${r.id}") { RequestPanel(r) } }
        if (shared.isNotEmpty()) {
            val outside = loose.map { (c, n) -> Money(c, n) }; val lines = shared.size + outside.size
            item("sh") { Heading("Shared groups") }
            cells(shared, { it.id }) { i, g -> Cell(i, lines, onClick = { nav.go("group/${g.id}", "person") }) { GroupTile(g.type, 42.dp); Two(g.name, null); Owing(s.pairs(g.id).firstOrNull { it.first == id }?.second) } }
            cells(outside, { "loose-${it.currency}" }) { i, m -> Cell(shared.size + i, lines) { Disc(R.drawable.ic_person, 42.dp); Two("Without a group", null); Owing(m) } }
            val sums = (shared.flatMap { g -> s.pairs(g.id).filter { it.first == id }.map { it.second } } + outside).groupBy { it.currency }.mapValues { m -> m.value.sumOf { it.amountCents } }.filterValues { it != 0L }
            if (all && sums != nets.associate { it.currency to it.amountCents }) item("differ") { Small("Overall evens out debts across all your groups, so it can differ from these added up.", Modifier.padding(28.dp, 10.dp), lines = 3) }
        }
        feed(s, between, paid, "person", id)
    }
    if (sharing) ShareRequest(id, null) { sharing = false }
}
@Composable fun PersonSettings(id: String) {
    val s = LocalStore.current; val nav = LocalNav.current; var sure by remember { mutableStateOf(false) }; val f = s.people.firstOrNull { it.userId == id }; val shared = s.sharedGroups.filter { g -> g.members.any { it.userId == id } }
    Page("Friend settings", grouped = true, pulls = false) {
        item { Cell { Avatar(id, s.name(id), 56.dp); Two(s.name(id), f?.email, FontWeight.Medium) } }
        if (shared.isNotEmpty()) { item { Heading("Shared groups") }; cells(shared, { it.id }) { i, g -> Cell(i, shared.size, onClick = { nav.go("group/${g.id}") }) { GroupTile(g.type, 40.dp); Two(g.name, null) } } }
        item { Spacer(Modifier.height(18.dp)); Cell(onClick = { sure = true }) { Body("Remove from friends list", color = P.owe) }; Small("Groups and expenses you share stay as they are.", Modifier.padding(28.dp, 10.dp), lines = 3) }
    }
    if (sure) Ask("Remove ${s.name(id)}?", { sure = false }, "Remove", "Groups and expenses you share stay as they are.", danger = true) { s.attempt { s.removeFriend(id); nav.open("home") }; null }
}

@Composable fun GroupSettings(id: String) {
    val s = LocalStore.current; val nav = LocalNav.current; val context = LocalContext.current; val g = s.group(id) ?: return Page("Group settings") { }
    var name by rememberSaveable { mutableStateOf(g.name) }; var new by rememberSaveable { mutableStateOf("") }; var ask by remember { mutableStateOf<String?>(null) }; var out by remember { mutableStateOf<Member?>(null) }; var contacts by remember { mutableStateOf(false) }
    fun rename() { val n = name.trim(); if (n.isNotEmpty() && n != g.name) s.attempt { s.update(id, name = n); Haptics.success() } }
    fun add() { val n = new.trim(); if (n.isNotEmpty()) { new = ""; s.attempt({ new = n }) { s.addMember(id, n); Haptics.success() } } }
    DisposableEffect(Unit) { onDispose { rename() } }
    Page("Group settings", grouped = true, pulls = false, modifier = Modifier.imePadding()) {
        item { Heading("Name"); Field(name, { name = it }, "Group name", Modifier.padding(horizontal = 12.dp), bg = P.cell, done = ::rename) }
        item { Heading("People") }
        cells(g.members, { it.userId }) { i, m -> Cell(i, g.members.size + 2, Modifier.animateItem()) {
            if (!m.userId.startsWith("usr_")) UnjoinedPerson(m.userId, m.displayName, id, Modifier.weight(1f)) { RoundButton(R.drawable.ic_close, "Remove ${m.displayName}", tint = P.muted) { out = m } }
            else { Avatar(m.userId, m.displayName, 38.dp); Two(if (m.userId == s.myId) "${m.displayName} (you)" else m.displayName, null)
                if (m.userId != s.myId) RoundButton(R.drawable.ic_close, "Remove ${m.displayName}", tint = P.muted) { out = m } }
        } }
        item("contacts") { Cell(1, 3, onClick = { contacts = true }) { Disc(R.drawable.ic_person_add, 38.dp); Two("Add from your contacts", null) } }
        item("link") { Cell(2, 3, onClick = { share(context, s.joinLink(g.inviteCode)) }) { Disc(R.drawable.ic_key, 38.dp); Two("Share invite link", null) } }
        item("new") { Field(new, { new = it }, "Add someone by name", Modifier.padding(12.dp, 8.dp), bg = P.cell, caps = KeyboardCapitalization.Words, end = if (new.isBlank()) null else ({ LinkButton("Add") { add() } }), done = ::add) }
        item { Spacer(Modifier.height(10.dp)); Cell { Two("Simplify debts", "Combines what people owe so the group settles in fewer payments.", lines = 3); Toggle(g.simplifyDebts, modifier = Modifier.semantics { contentDescription = "Simplify debts" }) { v -> s.attempt { s.update(id, simplify = v) } } } }
        item { val mine = g.createdBy == s.myId; Spacer(Modifier.height(18.dp))
            Cell(0, if (mine) 2 else 1, onClick = { ask = "leave" }) { Body("Leave group", color = P.owe) }
            if (mine) Cell(1, 2, onClick = { ask = "delete" }) { Body("Delete group", color = P.owe) }
            Small("You can leave once you're settled up here.", Modifier.padding(28.dp, 10.dp), lines = 2) }
    }
    when (ask) {
        "leave" -> Ask("Leave “${g.name}”?", { ask = null }, "Leave group", danger = true) { s.attempt { s.remove(s.myId, id); nav.open("groups") }; null }
        "delete" -> Ask("Delete “${g.name}”?", { ask = null }, "Delete group", "Its expenses go for everyone in it.", danger = true) { s.attempt { s.deleteGroup(id); nav.open("groups") }; null }
    }
    if (contacts) {
        fun here(c: ContactPick) = s.group(id)?.members.orEmpty().any { it.userId == c.userId || (c.userId == null && it.displayName.equals(c.name, true)) }
        ContactsSheet({ contacts = false }, has = ::here) { c -> if (!here(c)) s.attempt { s.addMember(id, c.name, c.userId); Haptics.success() } }
    }
    out?.let { m -> Ask("Remove ${m.displayName}?", { out = null }, "Remove", danger = true) { s.attempt { s.remove(m.userId, id) }; null } }
}

@Composable fun NewGroup() {
    val focuses = LocalFocusManager.current; val s = LocalStore.current; val nav = LocalNav.current; val focus = remember { FocusRequester() }
    var name by rememberSaveable { mutableStateOf("") }; var type by rememberSaveable { mutableStateOf(GroupType.Trip) }; var typed by rememberSaveable { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }
    var picked by remember { mutableStateOf(setOf<String>()) }; var names by remember { mutableStateOf(listOf<String>()) }
    /* Picked from contacts: on SplitEco, but not someone you split with yet. */
    var met by remember { mutableStateOf(listOf<Friend>()) }; var contacts by remember { mutableStateOf(false) }
    fun add() { val n = typed.trim(); if (n.isNotEmpty() && n !in names) { names = names + n; typed = "" } }
    LaunchedEffect(Unit) { delay(260); runCatching { focus.requestFocus() } }
    Page("New group", pulls = false, footer = { MainButton("Create group", enabled = name.isNotBlank(), busy = busy) { busy = true; s.attempt { try {
        val g = s.createGroup(name.trim(), type, s.people.filter { it.userId in picked } + met, names + listOfNotNull(typed.trim().ifEmpty { null })); Haptics.success(); nav.open("groups", "group/${g.id}")
    } finally { busy = false } } } }) {
        item { Column(Modifier.fillMaxWidth().padding(16.dp), Arrangement.spacedBy(18.dp), Alignment.CenterHorizontally) {
            GroupTile(type, 88.dp)
            Field(name, { name = it }, "Name the group", Modifier.focusRequester(focus), align = TextAlign.Center, style = MaterialTheme.typography.titleLarge, bg = P.card, caps = KeyboardCapitalization.Sentences)
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) { listOf(GroupType.Trip, GroupType.Home, GroupType.Couple, GroupType.Other).forEach { t -> val on = t == type
                Column(Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(if (on) P.action else P.card).clickable(role = Role.RadioButton) { if (!on) { Haptics.tick(); type = t } }.semantics { selected = on }.heightIn(min = 68.dp), Arrangement.spacedBy(4.dp, Alignment.CenterVertically), Alignment.CenterHorizontally) {
                    Glyph(t.icon, tint = if (on) P.onAction else P.ink); Text(t.name, color = if (on) P.onAction else P.ink, style = MaterialTheme.typography.labelMedium, maxLines = 1) } } }
        } }
        item { Heading("Who's in it?"); Field(typed, { typed = it }, "Add someone by name", Modifier.padding(horizontal = 12.dp).padding(bottom = 8.dp), bg = P.card, caps = KeyboardCapitalization.Words, end = if (typed.isBlank()) null else ({ LinkButton("Add") { add() } }), done = ::add) }
        item("contacts") { Cell(0, 1, Modifier.padding(bottom = 6.dp), { focuses.clearFocus(); contacts = true }) { Disc(R.drawable.ic_person_add, 38.dp); Two("From your contacts", null) } }
        val n = names.size + met.size + s.people.size
        cells(met, { "m-${it.userId}" }) { i, f -> Cell(i, n, Modifier.animateItem()) { Avatar(f.userId, f.displayName, 38.dp); Two(f.displayName, null); RoundButton(R.drawable.ic_close, "Remove ${f.displayName}", tint = P.muted) { met = met - f } } }
        cells(names, { "n-$it" }) { i, x -> Cell(met.size + i, n, Modifier.animateItem()) { Avatar(x, x, 38.dp); Two(x, null); RoundButton(R.drawable.ic_close, "Remove $x", tint = P.muted) { names = names - x } } }
        cells(s.people, { it.userId }) { i, f -> val on = f.userId in picked; Cell(met.size + names.size + i, n, Modifier.animateItem().semantics { selected = on }, { Haptics.tick(); picked = if (on) picked - f.userId else picked + f.userId }, Role.Checkbox) { Avatar(f.userId, f.displayName, 38.dp); Two(f.displayName, null); Tick(on) } }
    }
    if (contacts) {
        fun has(c: ContactPick) = c.userId?.let { id -> id in picked || met.any { it.userId == id } } ?: (c.name in names)
        ContactsSheet({ contacts = false }, has = ::has) { c -> val on = has(c); val id = c.userId
            when {
                id == null -> names = if (on) names - c.name else names + c.name
                s.people.any { it.userId == id } -> picked = if (on) picked - id else picked + id
                else -> met = if (on) met.filter { it.userId != id } else met + Friend(id, c.name, avatarUrl = c.avatarUrl)
            }
        }
    }
}
/** 26 dp to look at; its row is what you press. */
@Composable fun Tick(on: Boolean) {
    val k by androidx.compose.animation.core.animateFloatAsState(if (on) 1f else 0f, Motion.snap(), label = "tick")
    Box(Modifier.size(26.dp).border(2.dp, if (on) P.action else P.strong, RoundedCornerShape(8.dp)).clip(RoundedCornerShape(8.dp)).background(if (on) P.action else androidx.compose.ui.graphics.Color.Transparent), Alignment.Center) { if (k > 0.02f) Glyph(R.drawable.ic_check, size = (20 * k).coerceAtLeast(0f).dp, tint = P.onAction) }
}

/** An invite someone sent: which group it is, and who you join as. */
@Composable fun JoinGroup(start: String) {
    val s = LocalStore.current; val nav = LocalNav.current; val clip = LocalClipboard.current; val scope = rememberCoroutineScope(); val focus = LocalFocusManager.current
    var typed by rememberSaveable { mutableStateOf(start) }; var found by remember { mutableStateOf<Invite?>(null) }; var problem by remember { mutableStateOf<String?>(null) }; var busy by remember { mutableStateOf(false) }
    fun look() { val c = inviteCode(typed); if (c.isEmpty() || busy) return; busy = true; problem = null; focus.clearFocus(); scope.launch {
        try { found = s.api.get<Invite>("/splits/invites/$c") } catch (e: ApiError) { Haptics.error(); problem = if (e.status == 0) e.message else "That link or code didn't match a group. Check it, or ask for a new one." } finally { busy = false } } }
    fun join(f: Invite) { busy = true; s.attempt { try {
        if (!f.alreadyMember) { s.api.run("POST", "/splits/invites/${inviteCode(typed)}/join"); Haptics.success() }
        s.refresh(); nav.open("groups", "group/${f.group.id}"); if (!f.alreadyMember) s.say("You're in ${f.group.name}")
    } finally { busy = false } } }
    LaunchedEffect(Unit) { if (start.isNotEmpty()) look() }
    val f = found; val who = f?.person ?: f?.claimable?.firstOrNull()
    Page("Join a group", pulls = false, footer = { MainButton(if (f == null) "Find the group" else if (f.alreadyMember) "Open group" else "Join as ${who?.displayName ?: "yourself"}", enabled = if (f == null) inviteCode(typed).isNotEmpty() else f.used != true, busy = busy) { if (f == null) look() else join(f) } }) {
        item { Column(Modifier.fillMaxWidth().padding(16.dp), Arrangement.spacedBy(10.dp), Alignment.CenterHorizontally) {
            Field(typed, { typed = it; found = null; problem = null }, "Invite link or code", action = ImeAction.Go, bg = P.card, done = ::look, end = if (typed.isNotEmpty()) null else ({ LinkButton("Paste") { scope.launch { clip.getClipEntry()?.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.let { typed = "$it"; look() } } } }))
            when {
                f != null -> {
                    Spacer(Modifier.height(8.dp)); GroupTile(f.group.type, 88.dp); Text(f.group.name, color = P.ink, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
                    Body(if (f.group.memberCount == 1) "1 person" else "${f.group.memberCount} people", color = P.muted)
                    Body(when {
                        f.used == true -> "Someone already used this invite. Ask ${f.person?.invitedBy ?: "the group"} for a new one."
                        f.alreadyMember -> "You're already in this group."
                        f.person != null -> "You'll join as ${f.person.displayName}${f.person.invitedBy?.let { ", invited by $it" } ?: ""}. What they paid and owe becomes yours."
                        who != null -> "You were added as ${who.displayName} with your email, so you'll join as them."
                        else -> "You'll join as yourself. If someone added you by name, ask them for your personal invite link instead."
                    }, lines = 5, align = TextAlign.Center)
                }
                problem != null -> Body(problem!!, color = P.owe, lines = 4, align = TextAlign.Center)
                else -> Small("Ask someone in the group to send you its link, or read you the code.", lines = 3, align = TextAlign.Center)
            }
        } }
    }
}
