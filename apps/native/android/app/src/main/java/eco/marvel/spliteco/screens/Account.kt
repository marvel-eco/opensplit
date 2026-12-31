package eco.marvel.spliteco.screens

import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

private class Way(val icon: Int, val title: String, val value: String? = null, val go: () -> Unit)
private fun LazyListScope.ways(title: String?, rows: List<Way>) = item(title ?: rows[0].title) {
    if (title != null) Heading(title) else Spacer(Modifier.height(16.dp))
    rows.forEachIndexed { i, w -> Cell(i, rows.size, onClick = w.go) { Glyph(w.icon, tint = P.ink); Body(w.title, Modifier.weight(1f)); w.value?.let { Small(it, Modifier.widthIn(max = 150.dp)) } } }
}
private val looks = listOf("system" to "System", "light" to "Light", "gray" to "Gray", "black" to "Black")
@Composable private fun Footer(text: String, color: androidx.compose.ui.graphics.Color = P.muted) = Small(text, Modifier.padding(28.dp, 8.dp), color, lines = 8)

@Composable fun Account() {
    val s = LocalStore.current; val nav = LocalNav.current; val uri = LocalUriHandler.current; var leaving by remember { mutableStateOf(false) }; val me = s.data.me
    Page("Account", root = true, grouped = true, pulls = false) {
        item("me") { Cell(onClick = { nav.go("profile") }) { Avatar(me.id, me.displayName ?: "", 56.dp); Column(Modifier.weight(1f)) { androidx.compose.material3.Text(me.displayName ?: "Your name", color = P.ink, style = androidx.compose.material3.MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Medium); me.email?.let { Small(it) } } } }
        ways("Payments", listOf(Way(R.drawable.ic_account_balance, "UPI ID", s.data.handles[s.myId]) { nav.go("upi") }, Way(R.drawable.ic_sync_alt, "Settle all balances") { nav.settle = Asked(null, null) }))
        ways("Your money", listOf(Way(R.drawable.ic_description, "All expenses") { nav.go("all") }, Way(R.drawable.ic_speed, "Budgets") { nav.go("budgets") }, Way(R.drawable.ic_repeat, "Recurring expenses") { nav.go("recurring") }, Way(R.drawable.ic_receipt_long, "Bills") { nav.go("bills") },
            Way(R.drawable.ic_download, "Import a group (CSV)") { nav.go("import") }, Way(R.drawable.ic_key, "Join a group") { nav.go("join") }))
        ways("Preferences", listOf(Way(R.drawable.ic_light_mode, "Appearance", looks.first { it.first == Prefs.appearance }.second) { nav.go("look") }, Way(R.drawable.ic_notifications, "Notifications") { nav.go("alerts") }, Way(R.drawable.ic_auto_awesome, "AI connectors") { nav.go("connectors") }))
        ways(null, listOf(Way(R.drawable.ic_lock, "Privacy") { uri.openUri("https://spliteco.app/privacy") }, Way(R.drawable.ic_gavel, "Terms") { uri.openUri("https://spliteco.app/terms") }))
        item("out") { Spacer(Modifier.height(16.dp)); Cell(onClick = { leaving = true }) { Body("Log out", Modifier.fillMaxWidth(), P.owe, align = TextAlign.Center) } }
    }
    if (leaving) Ask("Log out of SplitEco?", { leaving = false }, "Log out", danger = true,
        text = s.sendings.count { it.saved == null && !it.gone }.let { n -> if (n == 0) null else "${if (n == 1) "One split isn't" else "$n splits aren't"} saved yet. ${if (n == 1) "It stays" else "They stay"} on this phone and ${if (n == 1) "goes" else "go"} out when you sign in again." }) { s.signOut(); null }
}

@Composable fun ProfilePage() {
    val s = LocalStore.current; val me = s.data.me; var name by rememberSaveable { mutableStateOf(me.displayName ?: "") }; var menu by remember { mutableStateOf(false) }; var deleting by remember { mutableStateOf(false) }
    val n = name.trim(); val changed = n.isNotEmpty() && n != me.displayName; val focus = LocalFocusManager.current
    fun save() { if (changed) { focus.clearFocus(); s.attempt { s.rename(n); Haptics.success(); s.say("Name saved") } } }
    Page("Your profile", grouped = true, pulls = false, actions = { if (changed) LinkButton("Save") { save() } }) {
        item { Box(Modifier.fillMaxWidth().padding(16.dp), Alignment.Center) { Avatar(me.id, me.displayName ?: "", 88.dp) } }
        item { Heading("Name"); Field(name, { name = it }, "Your name", Modifier.padding(horizontal = 12.dp), bg = P.cell, caps = KeyboardCapitalization.Words, done = ::save) }
        me.email?.let { item { Heading("Email"); Cell { androidx.compose.foundation.text.selection.SelectionContainer { Body(it, color = P.muted) } } } }
        item { Spacer(Modifier.height(16.dp)); Box { Cell(onClick = { menu = true }) { Body("Currency", Modifier.weight(1f)); Small("${Currency.preferred} (${Currency.symbol(Currency.preferred).trim()})"); Glyph(R.drawable.ic_expand_more, size = 20.dp, tint = P.muted) }
            Menu(menu, { menu = false }, androidx.compose.ui.unit.DpOffset(140.dp, 0.dp)) { Currency.all.forEach { c -> MenuRow("$c (${Currency.symbol(c).trim()})", chosen = c == Currency.preferred) { Haptics.tick(); menu = false; Currency.preferred = c } } } }
            Footer("Used for new groups, and shown first when you have balances in several.") }
        item { Spacer(Modifier.height(16.dp)); Cell(onClick = { deleting = true }) { Body("Delete account", color = P.owe) }
            Footer("Your profile, notifications, UPI ID and saved bills are removed. Expenses you share stay in those groups under “Deleted user” so balances still add up. This can't be undone.") }
    }
    if (deleting) Ask("Delete your account?", { deleting = false }, "Delete account", "This can't be undone. Type delete to confirm.", "", "Type delete", danger = true) { t -> if (t.trim().lowercase() != "delete") "Type delete to confirm" else { s.attempt { s.deleteAccount() }; null } }
}

@Composable fun UpiPage() {
    val s = LocalStore.current; val nav = LocalNav.current; var upi by rememberSaveable { mutableStateOf(s.data.handles[s.myId] ?: "") }; var wrong by remember { mutableStateOf(false) }
    fun save() { val u = upi.trim(); if (u.isNotEmpty() && !Regex("[a-zA-Z0-9.\\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}").matches(u)) { Haptics.error(); wrong = true } else s.attempt { s.setUpi(u.ifEmpty { null }); Haptics.success(); nav.back(); s.say(if (u.isEmpty()) "UPI ID removed" else "UPI ID saved") } }
    Page("UPI ID", grouped = true, pulls = false, actions = { LinkButton("Save") { save() } }) {
        item { Field(upi, { upi = it; wrong = false }, "name@bank", Modifier.padding(horizontal = 12.dp), KeyboardType.Email, bg = P.cell, done = ::save); if (wrong) Footer("A UPI ID looks like name@bank", P.owe) else Footer("Friends who owe you see this when they settle up.") }
    }
}

private val order = listOf("all", "food", "groceries", "transport", "utilities", "entertainment", "lodging", "general")
private fun budgetName(c: String) = if (c == "all") "Everything" else Category.entries.firstOrNull { it.id == c }?.label ?: c
@Composable fun BudgetsPage() {
    val s = LocalStore.current; val cur = s.standing?.currency ?: Currency.preferred; val l = rememberLoad(cur) { s.api.get<BudgetsR>("/splits/budgets").budgets }; var editing by remember { mutableStateOf<Pair<String, String>?>(null) }; var menu by remember { mutableStateOf(false) }
    val rows = remember(s.counted, cur) { spendRows(s.counted, s.myId, cur) }
    Page("Budgets", grouped = true, onRefresh = l::again) { loaded(l) { all ->
        val mine = all.filter { it.currency == cur }.sortedBy { order.indexOf(it.category) }
        if (mine.isNotEmpty()) item("m") { Heading(LocalDate.now().format(DateTimeFormatter.ofPattern("MMMM"))) }
        cells(mine, { it.category }) { i, b -> val u = budgetUse(rows, b.category, b.limitCents); val c = Category.entries.firstOrNull { it.id == b.category }
            SwipeRow(cellShape(i, mine.size), null, { Haptics.delete(); s.attempt { s.api.call("DELETE", "/splits/budgets", mapOf("category" to b.category, "currency" to cur), null, null); l.value = l.value?.minus(b) } }, Modifier.animateItem()) {
                Row(Modifier.fillMaxWidth().clickable { editing = b.category to Amount.text(b.limitCents) }.semantics(mergeDescendants = true) {}.padding(16.dp, 12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                    if (c != null) CategoryDisc(c, 38.dp) else Box(Modifier.size(38.dp), Alignment.Center) { BrandCoin(26.dp) { 0f } }
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically) { Body(budgetName(b.category), Modifier.weight(1f), weight = FontWeight.Medium); Small("${u.spent.moneyWhole(cur)} of ${u.limit.moneyWhole(cur)}") }
                        Box(Modifier.padding(vertical = 7.dp).fillMaxWidth().height(8.dp).clip(CircleShape).background(P.raised)) { Box(Modifier.fillMaxHeight().fillMaxWidth(u.fraction.toFloat().coerceIn(0f, 1f)).background(if (u.limit > 0 && u.spent.toDouble() / u.limit > 0.9) P.owe else P.ink, CircleShape)) }
                        Small(if (u.over > 0) "Over by ${u.over.moneyWhole(cur)}" else "${(u.limit - u.spent).moneyWhole(cur)} left", color = if (u.over > 0) P.owe else P.muted)
                    }
                }
            } }
        item("add") { val left = order.filter { c -> mine.none { it.category == c } }; Spacer(Modifier.height(12.dp))
            if (left.isNotEmpty()) Box { Cell(onClick = { menu = true }) { Glyph(R.drawable.ic_add, tint = P.ink); Body("Add a budget") }; Menu(menu, { menu = false }, androidx.compose.ui.unit.DpOffset(28.dp, 0.dp)) { left.forEach { c -> MenuRow(budgetName(c)) { menu = false; editing = c to "" } } } }
            Footer("A monthly limit on your own share. Only you see it.") }
    } }
    editing?.let { (c, start) -> Ask(budgetName(c), { editing = null }, "Save", start = start, hint = "Limit for a month", type = KeyboardType.Decimal) { t -> val v = budgetLimit(t)
        if (v == null) "Type a limit, like 6000" else { s.attempt { s.api.run("PUT", "/splits/budgets", buildJsonObject { put("category", c); put("currency", cur); put("limitCents", v) }); Haptics.success(); l.again() }; null } } }
}

@Composable fun RecurringPage() {
    val s = LocalStore.current; val l = rememberLoad { s.api.get<RulesR>("/splits/recurring").rules }
    Page("Recurring expenses", grouped = true, onRefresh = l::again) { loaded(l) { all ->
        if (all.isEmpty()) item { EmptyNote("Nothing repeats yet", "Pick Repeat when you add an expense and it adds itself each time.") }
        cells(all, { it.id }) { i, r -> SwipeRow(cellShape(i, all.size), null, { Haptics.delete(); s.attempt { s.api.run("DELETE", "/splits/recurring/${r.id}"); l.value = l.value?.minus(r) } }, Modifier.animateItem()) {
            Row(Modifier.fillMaxWidth().padding(16.dp, 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                Two("${r.description} · ${r.amountCents.moneyShort(r.currency)}", "${Cadence.label(r.cadence)}${s.group(r.groupId)?.let { " · ${it.name}" } ?: ""} · ${if (r.active) "next ${Day.label(Day.date(r.nextRunDate))}" else "paused"}", lines = 2)
                Toggle(r.active, modifier = Modifier.semantics { contentDescription = r.description }) { v -> fun put(x: Boolean) { l.value = l.value?.map { if (it.id == r.id) it.copy(active = x) else it } }; put(v); s.attempt({ put(!v) }) { s.api.run("PATCH", "/splits/recurring/${r.id}", buildJsonObject { put("active", v) }) } }
            }
        } }
    } }
}

@Composable fun BillsPage() {
    val s = LocalStore.current; val nav = LocalNav.current; val l = rememberLoad { s.api.get<BillsR>("/splits/bills").bills }
    Page("Bills", grouped = true, onRefresh = l::again) { loaded(l) { all ->
        if (all.isEmpty()) item { EmptyNote("No bills yet", "Receipts you scan are kept here until you split them.") }
        cells(all, { it.id }) { i, b -> SwipeRow(cellShape(i, all.size), null, { Haptics.delete(); s.attempt { s.api.run("DELETE", "/splits/bills/${b.id}"); l.value = l.value?.minus(b) } }, Modifier.animateItem().then(if (b.expenseId != null) Modifier.morph("expense/${b.expenseId}/bills", 20.dp) else Modifier)) {
            Row(Modifier.fillMaxWidth().clickable { if (b.expenseId != null) nav.go("expense/${b.expenseId}", "bills") else { nav.bill = b; nav.add() } }.padding(16.dp, 12.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
                CategoryDisc(b.scan.receipt?.category ?: Category.General, 38.dp); Two(b.merchant ?: b.summary, if (b.expenseId != null) "Split" else "Not split yet"); b.totalCents?.let { Body(it.moneyShort(b.currency ?: Currency.preferred)) }
            }
        } }
    } }
}

@Composable fun ImportPage() {
    val s = LocalStore.current; val nav = LocalNav.current; val context = LocalContext.current; val scope = rememberCoroutineScope()
    var csv by remember { mutableStateOf("") }; var name by remember { mutableStateOf("") }; var preview by remember { mutableStateOf<ImportPreview?>(null) }; var who by remember { mutableStateOf(mapOf<String, String>()) }; var busy by remember { mutableStateOf(false) }; var menu by remember { mutableStateOf<String?>(null) }
    fun read(u: Uri) { scope.launch {
        val text = withContext(Dispatchers.IO) { runCatching { context.contentResolver.openInputStream(u)!!.use { it.readBytes().decodeToString() } }.getOrNull() } ?: return@launch s.say("That file couldn't be read")
        val file = context.contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
        csv = text; name = file?.substringBeforeLast('.') ?: "Imported group"
        s.attempt { val p = s.api.send<PreviewR>("POST", "/splits/import/splitwise", buildJsonObject { put("csv", text); put("dryRun", true) }).preview
            who = p.members.associateWith { m -> if (m.equals(s.data.me.displayName, true)) "me" else s.people.firstOrNull { it.displayName.equals(m, true) }?.userId ?: "" }; preview = p }
    } }
    val choose = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let(::read) }
    fun run() { busy = true; s.attempt { try {
        val r = s.api.send<ImportedR>("POST", "/splits/import/splitwise", buildJsonObject { put("csv", csv); put("groupName", name.trim()); putJsonObject("mapping") { who.forEach { (m, w) -> putJsonObject(m) { put("kind", if (w == "me") "me" else if (w.isEmpty()) "new" else "user"); if (w.isNotEmpty() && w != "me") put("userId", w) } } } })
        s.refresh(); Haptics.success(); nav.open("groups", "group/${r.group.id}"); if (r.group.unjoined.isNotEmpty()) nav.go("matching/${r.group.id}"); s.say("${count(r.expensesImported, "expense")} imported")
    } finally { busy = false } } }
    Page("Import a group", grouped = true, pulls = false, footer = preview?.let { { MainButton("Import", enabled = who.values.count { it == "me" } == 1 && name.isNotBlank(), busy = busy) { run() } } }) {
        item { Cell(onClick = { choose.launch(arrayOf("text/*", "application/csv", "application/vnd.ms-excel")) }) { Glyph(R.drawable.ic_download, tint = P.ink); Body("Choose a CSV file") }; Footer("In Splitwise, open the group on the web and pick Export as spreadsheet.") }
        preview?.let { p ->
            item { Heading("Group name"); Field(name, { name = it }, "Name", Modifier.padding(horizontal = 12.dp), bg = P.cell) }
            item { Heading("Who is who") }
            cells(p.members, { it }) { i, m -> val w = who[m].orEmpty(); fun set(v: String) { Haptics.tick(); who = who + (m to v); menu = null }
                Box { Cell(i, p.members.size, onClick = { menu = m }) { Body(m, Modifier.weight(1f)); Small(if (w == "me") "Me" else if (w.isEmpty()) "Someone new" else s.name(w)); Glyph(R.drawable.ic_expand_more, size = 20.dp, tint = P.muted) }
                    Menu(menu == m, { menu = null }, androidx.compose.ui.unit.DpOffset(120.dp, 0.dp)) { MenuRow("Someone new", chosen = w.isEmpty()) { set("") }; MenuRow("Me", chosen = w == "me") { set("me") }; s.people.forEach { f -> MenuRow(f.displayName, chosen = w == f.userId) { set(f.userId) } } } } }
            item { Footer("${count(p.expenseCount, "expense")} and ${count(p.paymentCount, "payment")}" + p.warnings.joinToString("") { "\n$it" }) }
        }
    }
}

@Composable fun AppearancePage() = Page("Appearance", grouped = true, pulls = false) {
    cells(looks, { it.first }) { i, (id, label) -> val on = Prefs.appearance == id; Cell(i, looks.size, Modifier.semantics { selected = on }, { if (!on) { Haptics.tick(); Prefs.appear(id) } }, Role.RadioButton) { Body(label, Modifier.weight(1f)); if (on) Glyph(R.drawable.ic_check, tint = P.ink) } }
    item { Footer("System follows the phone's own setting.") }
}

private fun count(n: Int, what: String) = "$n $what" + if (n == 1) "" else "s"
private val alerts = listOf("expense_added" to "New expenses", "payment_recorded" to "Payments", "comment_added" to "Comments", "reminder" to "Settle-up reminders", "monthly_summary" to "Monthly summary")
@Composable fun AlertsPage() {
    val s = LocalStore.current; val l = rememberLoad { s.api.get<PrefsR>("/splits/notification-preferences").preferences }
    val push = s.push; val context = LocalContext.current; val scope = rememberCoroutineScope()
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) scope.launch { push.set(true) } else s.syncPush() }
    Page("Notifications", grouped = true, pulls = false) {
        if (push.ready) item("phone") {
            Cell { Body("Notifications on this phone", Modifier.weight(1f), lines = 2); Toggle(push.on, !push.blocked, Modifier.semantics { contentDescription = "Notifications on this phone" }) { v ->
                if (v && push.asks) { Prefs.pushAsked = true; ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) } else scope.launch { push.set(v) }
            } }
            if (push.blocked) { LinkButton("Open settings", Modifier.padding(horizontal = 12.dp)) { context.startActivity(push.settings()) }; Footer("They're turned off for SplitEco in your phone's settings.") }
            Spacer(Modifier.height(16.dp))
        }
        loaded(l) { on ->
        cells(alerts, { it.first }) { i, (id, label) -> Cell(i, alerts.size) { Body(label, Modifier.weight(1f), lines = 2); Toggle(on[id] ?: true, modifier = Modifier.semantics { contentDescription = label }) { v -> l.value = on + (id to v); s.attempt({ l.value = on }) { l.value = s.setPref(id, v) } } } }
        item { Footer("These cover every device you're signed in on.") }
    } }
}
@Composable fun ConnectorsPage() { val uri = LocalUriHandler.current; Page("AI connectors", grouped = true, pulls = false) { item {
    Cell(onClick = { uri.openUri("https://spliteco.app/account") }) { Glyph(R.drawable.ic_open_in_new, tint = P.ink); Body("Set up on the website") }
    Footer("Connect Claude or another assistant to add expenses and check balances for you. Connecting and disconnecting happens on the SplitEco website for now.")
} } }
