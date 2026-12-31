package eco.marvel.spliteco.screens

import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import androidx.compose.ui.util.lerp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewmodel.compose.viewModel
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.*
import java.util.UUID
import kotlin.math.abs
import kotlin.math.roundToLong
import kotlinx.coroutines.*

/** What the scanner hands back: the scan, whether to split it by its items, and the photo it was read from. */
class Scanned(val scan: Scan, val items: Boolean, val photo: ByteArray)

/** Everything typed so far. It outlives the page, so the camera or a turned phone loses nothing. */
class Form : ViewModel() {
    var ready = false
    var editing: Expense? = null
    var bill: Bill? = null
    var shot: Scanned? = null
    var key = UUID.randomUUID().toString()
    /** An open split the server never got; closing the page leaves it in the outbox. */
    var failed: Sending? = null
    /** Opened again from the outbox, which holds it until this one is saved. */
    var from: String? = null
    /** The bill it was scanned from, kept on the server already. */
    var billId: String? = null
    var receipt: String? = null
    var picked = false
    var group by mutableStateOf<String?>(null)
    /** It starts where the split before it went. */
    var same by mutableStateOf(false)
    /** The scan asked to be split by its items. */
    private var itemised = false
    /** Split with these people and no group. */
    var others by mutableStateOf<List<String>>(emptyList())
    var amount by mutableStateOf("")
    /** ÷ × − + are out only when asked for. */
    var sums by mutableStateOf(false)
    var currency by mutableStateOf(Currency.preferred)
    var title by mutableStateOf("")
    var category by mutableStateOf(Category.General)
    var split by mutableStateOf(Division())
    var payer by mutableStateOf("")
    var day by mutableStateOf<LocalDate>(LocalDate.now())
    var notes by mutableStateOf("")
    var event by mutableStateOf<GroupEvent?>(null)
    var events by mutableStateOf<List<GroupEvent>>(emptyList())
    /** The event it starts in has been filled in, so coming back from a scan leaves your choice alone. */
    var placed = false
    var repeats by mutableStateOf<String?>(null)
    val cents get() = Amount.cents(amount)

    private fun ordered(s: Store, ids: List<String>) = ids.sortedBy { if (it == s.myId) 0 else 1 }
    fun choose(s: Store, id: String) {
        group = id; others = emptyList(); event = null
        if (amount.isEmpty()) currency = if (id == s.personal?.id) s.expenses.firstOrNull { it.groupId == id }?.currency ?: s.standing?.currency ?: Currency.preferred else s.group(id)?.defaultCurrency ?: currency
        settle(s, s.group(id)?.members?.map { it.userId } ?: listOf(s.myId))
    }
    fun with(s: Store, ids: List<String>) { others = ids; group = null; event = null; settle(s, listOf(s.myId) + ids) }
    private fun settle(s: Store, people: List<String>) {
        // A scanned receipt's lines stay when the group changes; everyone new starts in on each.
        val old = split; val all = ordered(s, people); val everyone = all.associateWith { ItemShare() }
        split = Division(people = all, items = old.items.map { it.copy(shares = everyone) }, adjustments = if (old.items.isEmpty()) emptyList() else old.adjustments,
            mode = if (old.items.isNotEmpty() && people.size > 1 && (old.mode == SplitMode.Items || itemised && old.people.size < 2)) SplitMode.Items else SplitMode.Equal)
        if (payer !in people) payer = s.myId
    }
    /** Without a Personal yet, it is made when the expense is saved. */
    fun personal(s: Store) = s.personal?.let { choose(s, it.id) } ?: run { group = null; others = emptyList(); event = null; settle(s, listOf(s.myId)) }

    fun start(s: Store, mode: String, id: String, startGroup: String, startPerson: String, kept: Bill?) {
        if (ready) return
        ready = true; payer = s.myId
        val unsent = if (mode == "unsent") s.sendings.firstOrNull { it.id == id } else null
        val from = if (mode == "new") null else if (unsent != null) unsent.row.copy(draftState = unsent.draft) else s.expense(id)
        if (from != null) {
            group = from.groupId; amount = Amount.text(from.amountCents); currency = from.currency; title = from.description; category = from.category; picked = true
            if (from.groupId == null) others = (from.shares.map { it.userId } + from.payers.map { it.userId }).distinct() - s.myId
            split = Division.of(from, ordered(s, s.group(from.groupId)?.members?.map { it.userId } ?: (listOf(s.myId) + others)))
            if (unsent != null) {
                this.from = unsent.id; day = Day.date(from.expenseDate); notes = from.notes ?: ""; payer = from.paidByUserId; receipt = from.receiptUrl; repeats = unsent.repeats; billId = unsent.bill
                if (unsent.change) editing = s.data.expenses.firstOrNull { it.id == from.id } ?: s.expense(from.id)
                unsent.scan?.let { x -> s.outbox.picture(unsent.id)?.let { shot = Scanned(x, false, it) } }
            }
            if (mode == "edit") { editing = from; day = Day.date(from.expenseDate); notes = from.notes ?: ""; payer = from.paidByUserId; receipt = from.receiptUrl }
        } else if (startGroup == "personal") personal(s)
        else {
            val at = startPlace(s.group(startGroup)?.id, startPerson.ifEmpty { null }, s.lastSplit?.takeIf { it.group == null || s.group(it.group) != null }, System.currentTimeMillis())
            if (at.group != null) choose(s, at.group) else if (at.people.isNotEmpty()) with(s, at.people) else personal(s)
            same = at.same
        }
        if (kept != null) { bill = kept; use(s, kept.scan, kept.scan.receipt?.items?.isNotEmpty() == true) }
    }
    fun use(s: Store, scan: Scan, items: Boolean) {
        val r = scan.receipt
        if (r == null) {
            scan.odometer?.reading?.let { notes = listOf(notes, "Odometer ${it.toLong()} ${scan.odometer.unit}").filter(String::isNotEmpty).joinToString("\n"); category = Category.Transport; picked = true }
            return
        }
        r.totalCents?.let { amount = Amount.text(it) }; r.merchant?.let { title = it }; r.currency?.takeIf { it in Currency.all }?.let { currency = it }
        r.category?.let { category = it; picked = true }; r.date?.let { day = Day.date(it) }
        itemised = items
        // Everyone starts in on every line; tap a face to take someone out.
        val everyone = split.active.associateWith { ItemShare() }
        split = split.copy(
            items = r.items.map { BillItem(name = it.name, qtyText = Division.plain(it.quantity), unitText = it.unitCents?.let(Amount::text) ?: "", totalText = Amount.text(it.totalCents), shares = everyone) },
            adjustments = listOf(Triple("tax", r.taxLabel ?: "Tax", r.taxCents), Triple("service", "Service", r.serviceCents), Triple("service", "Tip", r.tipCents), Triple("discount", "Discount", r.discountCents))
                .filter { (it.third ?: 0) != 0L }.map { BillAdjustment(kind = it.first, label = it.second, valueText = Amount.text(abs(it.third!!))) },
            mode = if (items && split.people.size > 1) SplitMode.Items else split.mode)
    }
    /** Several payers are kept as they are, and scaled if the amount changes. */
    val payers: List<Payer>? get() = editing?.takeIf { it.payers.size > 1 && payer == it.paidByUserId }?.let { e -> e.payers.zip(allocate(cents, e.payers.map { it.paidCents.toDouble() })).map { (p, c) -> Payer(p.userId, c) } }
}

/** One screen, no steps: type an amount, say what it was, save. */
@Composable fun AddExpense(mode: String, id: String, startGroup: String, startPerson: String, startEvent: String = "") {
    val s = LocalStore.current; val nav = LocalNav.current; val scope = rememberCoroutineScope(); val focus = LocalFocusManager.current; val f = viewModel { Form() }
    val shake = remember { Animatable(0f) }; val nudge = remember { Animatable(0f) }
    var saving by remember { mutableStateOf(false) }; var sheet by remember { mutableStateOf("") }; var menu by remember { mutableStateOf("") }
    val solo = if (f.group == null) f.others.isEmpty() else f.group == s.personal?.id; val cents = f.cents; val problem = if (cents > 0 && !solo) f.split.problem(cents, f.currency) else null
    val typing = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val to = s.group(f.group).let { g -> destination(g?.name, solo, g?.members?.size ?: 0, if (g != null && f.split.mode == SplitMode.Equal) f.split.people.filter { it !in f.split.included }.map { if (it == s.myId) "you" else s.name(it) } else emptyList(), f.others.map(s::name), f.same) }
    val billed = remember { val b = nav.bill; f.start(s, mode, id, startGroup, startPerson, b); nav.bill = null; b?.scan?.receipt?.items?.isNotEmpty() == true }
    LaunchedEffect(Unit) { if (billed && !solo) { delay(450); sheet = "split" } }
    LaunchedEffect(nav.scanned) { nav.scanned?.let { nav.scanned = null; f.shot = it; f.use(s, it.scan, it.items); if (it.items && !solo) scope.launch { delay(350); sheet = "split" } } } // Not in this effect: clearing the scan ends it.
    LaunchedEffect(f.group) { f.events = emptyList(); val g = f.group; if (g != null && !solo) { f.events = runCatching { s.api.get<EventsR>("/splits/groups/$g/events").events }.getOrDefault(emptyList()); if (!f.placed && f.events.isNotEmpty()) { f.placed = true; val e = f.editing?.eventId ?: s.sendings.firstOrNull { it.id == f.from }?.body?.eventId ?: startEvent; f.event = f.events.firstOrNull { it.id == e } } } }
    DisposableEffect(Unit) { onDispose { f.failed?.let { if (nav.place() != "scan") { s.send(it); f.failed = null } } } }

    fun refuse(why: String) { Haptics.error(); scope.launch { shake.shiver() }; s.say(why) }
    fun save(open: Boolean = false) {
        if (saving) return
        if (cents <= 0) return refuse("Type an amount first")
        if (!open && problem != null) return refuse(problem)
        saving = true; focus.clearFocus()
        val e = f.editing; val moved = e != null && e.groupId != f.group; val d = f.split
        val people = if (open && d.mode == SplitMode.Items) d.parts(cents).let { p -> d.active.map { Participant(it, p[it] ?: 0) } } else d.inputs(cents)
        val b = ExpenseBody(f.group, f.title.trim().ifEmpty { f.category.label }, f.category, f.currency, cents, d.mode.method, f.payer, f.payers, people, "${f.day}", f.notes.trim().ifEmpty { null }, f.event?.id, f.receipt,
            if (open) "open" else "finalized", if (open) d.draft else null)
        val parts = d.parts(cents); val payers = b.payers ?: listOf(Payer(f.payer, cents)); val now = System.currentTimeMillis()
        val row = Expense(e?.id ?: newExpenseId(), f.group, b.description, b.category, b.currency, cents, b.splitMethod, payers.maxBy { it.paidCents }.userId, b.expenseDate, b.notes, b.status, e?.createdBy ?: s.myId, e?.createdAt ?: "${Instant.ofEpochMilli(now)}",
            payers, people.map { Share(it.userId, parts[it.userId] ?: 0) }, b.eventId, e?.recurringRuleId, b.receiptUrl, b.draftState, e?.orgId ?: (s.group(f.group) ?: s.personal)?.orgId.orEmpty())
        val item = Sending(if (e == null) row.id else "${row.id}~${f.key.take(8)}", s.myId, b, row, f.key, now, e != null, moved, d.draft, f.bill?.id ?: f.billId, f.shot?.scan, f.repeats)
        if (!open) {
            // The window goes now; the outbox sends it. What was opened again from there gives way to this one.
            f.from?.let(s.outbox::discard)
            s.send(item, f.shot?.photo); f.failed = null
            if (e == null) s.lastSplit = LastSplit(now, row.groupId, if (row.groupId == null) row.others(s.myId) else emptyList())
            s.fresh = row.id; nav.foldInto(row, s.personal?.id, s.myId)
            // The page takes the row's name first, then closes into it.
            s.scope.launch { delay(48); nav.saved(row, s.personal?.id, s.myId); delay(320); Haptics.add() }
            return
        }
        // An open split waits for the server, because others join it. The store's own scope: closing the page doesn't stop a save that is on its way.
        s.scope.launch {
            try {
                val done = s.save(b, e?.id, f.key, moved); f.from?.let(s.outbox::discard)
                if (e == null) s.lastSplit = LastSplit(System.currentTimeMillis(), done.groupId, if (done.groupId == null) done.others(s.myId) else emptyList())
                f.failed = null; Haptics.success(); s.fresh = done.id
                nav.foldInto(done, s.personal?.id, s.myId); delay(48); nav.saved(done, s.personal?.id, s.myId); s.say("${done.description} saved")
                if (f.repeats != null) try { s.repeat(item, done) } catch (x: ApiError) { s.say("${b.description} was added, but repeating it could not be set up.") }
                val kept = f.bill?.id ?: f.billId; val shot = f.shot
                try { if (kept != null) s.link(kept, done.id) else if (shot != null) s.link(s.keepBill(shot.scan, shot.photo), done.id) } catch (x: ApiError) { s.say("${done.description} saved, but its receipt photo wasn't") }
                delay(400); s.refresh()
            } catch (x: CancellationException) { throw x } catch (x: Exception) {
                saving = false; val status = (x as? ApiError)?.status ?: 0
                // The same key means a retry can't add it twice, but a changed form is a new request.
                if (status >= 400) f.key = UUID.randomUUID().toString() else if (e == null) f.failed = item
                refuse(if (status == 0) "Not saved. You're offline" else (x as? ApiError)?.message ?: "Something went wrong. Try again.")
            }
        }
    }
    fun press(k: String) { val next = Amount.press(k, f.amount); if (next == f.amount) scope.launch { nudge.shiver(0.35f) } else { Haptics.key(); f.amount = next } }

    Box(Modifier.fillMaxSize().morph(nav.fold, page = true).background(P.page)) {
        Column(Modifier.fillMaxSize().systemBarsPadding().imePadding(), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(Modifier.fillMaxWidth().heightIn(min = if (short()) 52.dp else 60.dp).padding(start = 4.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                RoundButton(R.drawable.ic_close, "Close") { nav.back() }
                Text(if (f.editing == null) "Add expense" else "Edit expense", Modifier.weight(1f).padding(start = 4.dp).semantics { heading() }, P.ink, style = MaterialTheme.typography.titleLarge)
                RoundButton(R.drawable.ic_photo_camera, "Scan a receipt") { focus.clearFocus(); nav.go("scan") }
            }
            Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
                // Where it goes, always in view: the box opens the sheet, the line says who sees it.
                Pill({ focus.clearFocus(); sheet = "who" }, Modifier.semantics(mergeDescendants = true) { contentDescription = "Who’s in this: ${to.box}, ${to.line}" }) {
                    val g = s.group(f.group)
                    if (solo) Glyph(R.drawable.ic_account_balance_wallet, size = 20.dp, tint = P.ink) else if (g != null) GroupTile(g.type, 22.dp) else Faces(f.others.map { it to s.name(it) }, 24.dp)
                    Body(to.box, Modifier.widthIn(max = 220.dp).clearAndSetSemantics { }, weight = FontWeight.Medium)
                }
                Small(to.line, Modifier.padding(horizontal = 20.dp).clearAndSetSemantics { }, align = TextAlign.Center)
                val size = if (f.amount.length > 9) 32.sp else if (f.amount.length > 6) 46.sp else 62.sp
                Box(Modifier.fillMaxWidth(), Alignment.Center) {
                Row(Modifier.padding(start = 48.dp, end = 64.dp, top = if (short()) 0.dp else 6.dp).heightIn(min = if (short()) 56.dp else 76.dp).graphicsLayer { translationX = nudge.value * density }.pointerInput(Unit) { detectTapGestures { focus.clearFocus() } }, verticalAlignment = Alignment.CenterVertically) {
                    Box {
                        Box(Modifier.sizeIn(48.dp, 48.dp).clip(CircleShape).clickable(role = Role.Button) { menu = "currency" }.semantics { contentDescription = "Currency: ${f.currency}" }, Alignment.Center) { Text(Currency.symbol(f.currency).trim(), Modifier.clearAndSetSemantics { }, P.muted, fontSize = size * 0.55f, fontWeight = FontWeight.Medium) }
                        Menu(menu == "currency", { menu = "" }) { Currency.all.forEach { c -> MenuRow("$c  ${Currency.symbol(c)}", chosen = c == f.currency) { Haptics.tick(); menu = ""; f.currency = c } } }
                    }
                    Rolling(if (f.amount.isEmpty()) "0" else Amount.pretty(f.amount), cents, TextStyle(fontSize = size, fontWeight = FontWeight.Medium, letterSpacing = (-0.02).em), if (f.amount.isEmpty()) P.strong else P.ink, typed = true)
                }
                // Closing it keeps the sum that was typed.
                val on = f.sums && !typing
                Box(Modifier.align(Alignment.CenterEnd).padding(end = 12.dp).size(48.dp).clip(CircleShape).clickable(role = Role.Button) { Haptics.tick(); f.sums = !on; focus.clearFocus() }.semantics { contentDescription = if (on) "Hide plus and minus" else "Show plus and minus" }, Alignment.Center) {
                    Box(Modifier.size(38.dp).background(if (on) P.action else P.card, CircleShape), Alignment.Center) { Glyph(R.drawable.ic_plus_minus, size = 20.dp, tint = if (on) P.onAction else P.ink) }
                }
                }
                Line(f, solo, problem, s.myId)
                Row(Modifier.fillMaxWidth().padding(horizontal = 18.dp).padding(top = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
                    Box {
                        Box(Modifier.size(52.dp).clip(CircleShape).clickable(role = Role.Button) { menu = "category" }.semantics { contentDescription = "Category: ${f.category.label}" }, Alignment.Center) {
                            AnimatedContent(f.category, label = "category", transitionSpec = { (scaleIn(Motion.menu(), 0.6f) + fadeIn(Motion.fade())) togetherWith fadeOut(Motion.fade()) }) { CategoryDisc(it, 46.dp) }
                        }
                        Menu(menu == "category", { menu = "" }) { Category.entries.forEach { c -> MenuRow(c.label, picture = { CategoryDisc(c, 28.dp) }, chosen = c == f.category) { Haptics.tick(); menu = ""; f.picked = true; f.category = c } } }
                    }
                    Field(f.title, { f.title = it; if (!f.picked) guessCategory(it)?.let { c -> f.category = c } }, "What was it for?", Modifier.weight(1f), bg = P.card, caps = KeyboardCapitalization.Sentences)
                }
                if (!solo) Row(Modifier.padding(horizontal = 12.dp).padding(top = 8.dp), Arrangement.spacedBy(8.dp)) {
                    Box {
                        val many = f.payers; Pill({ menu = "payer" }) { Said("Paid by", if (many != null) "${many.size} people" else if (f.payer == s.myId) "you" else s.first(f.payer)) }
                        Menu(menu == "payer", { menu = "" }) { f.split.people.forEach { p -> MenuRow(s.full(p), picture = { Avatar(p, s.name(p), 28.dp) }, chosen = p == f.payer) { Haptics.tick(); menu = ""; f.payer = p } } }
                    }
                    Pill({ focus.clearFocus(); sheet = "split" }) { Said("Split", listOf("equally", "by amounts", "by percent", "by shares", "with extras", "by items")[f.split.mode.ordinal]) }
                }
            }
            if (!typing) {
                ChipRow {
                    Chip(Day.label(f.day), icon = R.drawable.ic_calendar_today) { sheet = "day" }
                    if (!solo && f.group != null) Box {
                        Chip(f.event?.let { "${it.emoji} ${it.name}".trim() } ?: "Event", f.event != null, R.drawable.ic_celebration) { menu = "event" }
                        Menu(menu == "event", { menu = "" }) {
                            MenuRow("No event", chosen = f.event == null) { Haptics.tick(); menu = ""; f.event = null }
                            f.events.forEach { e -> MenuRow("${e.emoji} ${e.name}".trim(), chosen = e == f.event) { Haptics.tick(); menu = ""; f.event = e } }
                            MenuRow("New event", R.drawable.ic_add) { menu = ""; focus.clearFocus(); sheet = "event" }
                        }
                    }
                    if (f.editing == null) Box {
                        Chip(f.repeats?.let(Cadence::label) ?: "Repeat", f.repeats != null, R.drawable.ic_repeat) { menu = "repeat" }
                        Menu(menu == "repeat", { menu = "" }) { (listOf(null to "Never") + Cadence.all).forEach { (c, l) -> MenuRow(l, chosen = c == f.repeats) { Haptics.tick(); menu = ""; f.repeats = c } } }
                    }
                    Chip(f.notes.ifEmpty { "Notes" }, f.notes.isNotEmpty(), R.drawable.ic_notes) { sheet = "notes" }
                }
                Keypad(f.sums, ::press)
            }
            MainButton(if (f.editing == null) to.save else "Save changes", Modifier.padding(16.dp, 10.dp).widthIn(max = 520.dp).graphicsLayer { translationX = shake.value * density }, busy = saving) { save() }
        }
        Toasts(Modifier.align(Alignment.BottomCenter).systemBarsPadding().imePadding().padding(bottom = 80.dp))
    }
    when (sheet) {
        "split" -> SplitSheet(f, s, solo, { sheet = "" }, { sheet = ""; nav.go("scan") }) { sheet = ""; save(true) }
        "notes" -> Sheet("Notes", { sheet = "" }, "Done") { Field(f.notes, { f.notes = it }, "Anything worth remembering", Modifier.padding(horizontal = 20.dp).padding(bottom = 20.dp), lines = 5, caps = KeyboardCapitalization.Sentences) }
        // An expense stays in the space it was added in, and one in a group can only move to another group.
        "who" -> f.editing.let { e -> WhoSheet(f, s, s.sharedGroups.filter { g -> e == null || e.orgId.isEmpty() || g.orgId == e.orgId || g.id == e.groupId }, e == null || e.groupId == null,
            e == null || e.groupId == s.personal?.id || s.homes(e).isNotEmpty()) { sheet = "" } }
        "event" -> f.group?.let { g -> EventSheet(g, null, { sheet = "" }) { e -> f.events = f.events + e; f.event = e } }
        "day" -> DayPicker(f.day, { sheet = "" }) { f.day = it }
    }
}
suspend fun Animatable<Float, *>.shiver(by: Float = 1f) { snapTo(0f); animateTo(0f, keyframes { durationMillis = 380; 14f * by at 50; -12f * by at 120; 8f * by at 190; -5f * by at 260 }) }

@Composable private fun Line(f: Form, solo: Boolean, problem: String?, me: String) {
    val cents = f.cents; val mine = (if (f.payer == me) cents else 0) - (f.split.parts(cents)[me] ?: 0)
    val sum = if (Amount.isSum(f.amount) && cents > 0) "= ${cents.moneyExact(f.currency)}" else ""; val dot = if (sum.isEmpty()) "" else " · "; val red = P.owe; val colour = P.money(mine)
    Text(buildAnnotatedString {
        if (cents == 0L) append(if (f.sums) "Type an amount or a sum" else "Type an amount") else if (solo) append(sum.ifEmpty { " " }) else {
            append(sum + dot)
            if (problem != null) withStyle(SpanStyle(red)) { append(problem) } else if (mine == 0L) append("No change for you")
            else { append(if (mine > 0) "You get back " else "You owe "); withStyle(SpanStyle(colour, fontWeight = FontWeight.SemiBold)) { append(mine.moneyExact(f.currency)) } }
        }
    }, Modifier.padding(horizontal = 20.dp).heightIn(min = 22.dp), P.muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium.merge(Digits))
}
@Composable private fun Pill(onClick: () -> Unit, modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) = Box(modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = onClick), Alignment.Center) {
    Row(Modifier.heightIn(min = 40.dp).background(P.card, RoundedCornerShape(12.dp)).padding(start = 14.dp, end = 10.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { content(); Glyph(R.drawable.ic_expand_more, size = 18.dp, tint = P.muted) }
}
@Composable private fun Said(a: String, b: String) = Text(buildAnnotatedString { append("$a "); withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(b) } }, Modifier.widthIn(max = 150.dp), P.ink, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun DayPicker(at: LocalDate, close: () -> Unit, set: (LocalDate) -> Unit) {
    val state = rememberDatePickerState(at.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli())
    val colors = DatePickerDefaults.colors(containerColor = P.sheet, selectedDayContainerColor = P.action, selectedDayContentColor = P.onAction, todayDateBorderColor = P.ink, todayContentColor = P.ink)
    DatePickerDialog(close, { LinkButton("Done") { state.selectedDateMillis?.let { set(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }; close() } }, dismissButton = { LinkButton("Cancel") { close() } }, colors = colors) { DatePicker(state, colors = colors) }
}

private val rows = listOf(listOf("1", "2", "3", "÷"), listOf("4", "5", "6", "×"), listOf("7", "8", "9", "−"), listOf(".", "0", "⌫", "+"))
private val keyNames = mapOf("⌫" to "Delete", "÷" to "Divided by", "×" to "Times", "−" to "Minus", "+" to "Plus", "." to "Point")
/** Small phones: everything above the keypad still has to be in view. */
@Composable private fun short() = LocalConfiguration.current.screenHeightDp < 760
/** [sums] is the fourth column, ÷ × − +. It slides in from the right as the number keys narrow. */
@Composable private fun Keypad(sums: Boolean, press: (String) -> Unit) {
    val h = if (short()) 44.dp else 50.dp; val open = animateFloatAsState(if (sums) 1f else 0f, Motion.snap(), label = "sums"); val shown by remember { derivedStateOf { open.value > 0.01f } }
    Layout({ rows.forEach { r -> r.take(3).forEach { Key(it, h, Modifier, press) } }; if (sums || shown) rows.forEach { r -> Key(r[3], h, Modifier.graphicsLayer { alpha = open.value.coerceIn(0f, 1f) }, press) } },
        Modifier.padding(horizontal = 16.dp).widthIn(max = 520.dp)) { keys, c ->
        val gap = 7.dp.roundToPx(); val tall = h.roundToPx(); val wide = c.maxWidth; val narrow = (wide - 3 * gap) / 4
        val digit = lerp((wide - 2 * gap) / 3, narrow, open.value)
        val placed = keys.mapIndexed { i, k -> k.measure(Constraints.fixed(if (i < 12) digit else narrow, tall)) }
        layout(wide, 4 * tall + 3 * gap) { placed.forEachIndexed { i, k -> if (i < 12) k.place(i % 3 * (digit + gap), i / 3 * (tall + gap)) else k.place(3 * (digit + gap), (i - 12) * (tall + gap)) } }
    }
}
/** Round, and square for as long as a finger is on it. It counts on touch-down, as a phone's own keypad does. */
@Composable private fun Key(k: String, h: Dp, modifier: Modifier, press: (String) -> Unit) {
    var down by remember { mutableStateOf(false) }; val act by rememberUpdatedState(press); val scope = rememberCoroutineScope(); val op = k[0] in Amount.OPS
    val corner by animateDpAsState(if (down) 12.dp else 26.dp, if (down) tween(60) else spring(0.6f, 800f), label = "key")
    Box(modifier.height(h).clip(RoundedCornerShape(corner.coerceAtLeast(0.dp))).background(if (down) P.strong else if (op) P.raised else P.card)
        .pointerInput(k) { detectTapGestures(onPress = {
            down = true; act(k)
            val again = if (k == "⌫") scope.launch { delay(400); while (true) { act(k); delay(90) } } else null
            try { tryAwaitRelease() } finally { again?.cancel(); down = false }
        }) }.semantics { role = Role.Button; contentDescription = keyNames[k] ?: k; onClick { act(k); true } }, Alignment.Center) {
        if (k == "⌫") Glyph(R.drawable.ic_backspace, tint = P.ink) else Text(k, Modifier.clearAndSetSemantics { }, P.ink, fontSize = with(LocalDensity.current) { 24.dp.toSp() })
    }
}

/** A sheet from the bottom edge: drag it, throw it or tap outside. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun Sheet(title: String, close: () -> Unit, action: String? = null, whole: Boolean = true, end: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.(hide: () -> Unit) -> Unit) {
    val state = rememberModalBottomSheetState(whole); val scope = rememberCoroutineScope()
    fun hide() { scope.launch { state.hide() }.invokeOnCompletion { close() } }
    ModalBottomSheet(close, sheetState = state, shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp), containerColor = P.sheet, contentColor = P.ink,
        dragHandle = { Box(Modifier.fillMaxWidth().height(36.dp), Alignment.Center) { Box(Modifier.size(32.dp, 4.dp).background(P.strong, CircleShape)) } }) {
        Box { CompositionLocalProvider(LocalCell provides P.sheet) { Column(Modifier.fillMaxWidth().imePadding()) {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 22.dp, end = 14.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(title, Modifier.weight(1f).semantics { heading() }, style = MaterialTheme.typography.titleLarge); if (action != null) LinkButton(action) { hide() }; end?.invoke()
            }
            content(::hide)
        } }; Toasts(Modifier.align(Alignment.BottomCenter).padding(bottom = 16.dp)) }
    }
}

private val info = mapOf(
    SplitMode.Equal to ("Split equally" to "Everyone ticked owes the same amount."), SplitMode.Exact to ("Split by exact amounts" to "Set exactly what each person owes."),
    SplitMode.Percentage to ("Split by percentages" to "Give each person a percentage."), SplitMode.Shares to ("Split by shares" to "2 shares pay twice as much as 1."),
    SplitMode.Adjust to ("Split by adjustment" to "Add extra for anyone who had more."), SplitMode.Items to ("Split by items" to "Tap the faces of who had each item."),
)
/** The six ways to split. */
@Composable private fun SplitSheet(f: Form, s: Store, solo: Boolean, close: () -> Unit, scan: () -> Unit, keepOpen: () -> Unit) = Sheet("Split", close, "Done") {
    val d = f.split; val total = f.cents; val parts = d.parts(total); val problem = if (if (d.mode == SplitMode.Items) d.items.isNotEmpty() else total > 0) d.problem(total, f.currency) else null; val (title, note) = info.getValue(d.mode)
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Body(title, weight = FontWeight.Medium); Small(note, lines = 2, align = TextAlign.Center)
        Row(Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 8.dp).selectableGroup(), Arrangement.spacedBy(6.dp)) { SplitMode.entries.forEach { m -> Mode(m, m == d.mode, Modifier.weight(1f)) { if (m != d.mode) { Haptics.tick(); f.split = d.copy(mode = m) } } } }
        if (d.mode == SplitMode.Items) Items(f, s, scan) else d.people.forEach { Person(f, s, it, parts[it] ?: 0) }
        AnimatedVisibility(problem != null) { Body(problem ?: "", Modifier.padding(top = 10.dp), P.owe, FontWeight.SemiBold, 2, TextAlign.Center) }
        if (!solo && total > 0) { MainButton("Leave it open for everyone", Modifier.padding(top = 18.dp), quiet = true) { keepOpen() }; Small("Save it as an open split. It counts once someone finishes it.", Modifier.padding(top = 8.dp), lines = 2, align = TextAlign.Center) }
    }
}
@Composable private fun Mode(m: SplitMode, on: Boolean, modifier: Modifier, pick: () -> Unit) {
    val corner by animateDpAsState(if (on) 24.dp else 12.dp, Motion.snap(), label = "mode"); val bg by animateColorAsState(if (on) P.action else P.raised, Motion.fade(), label = "bg"); val fg = if (on) P.onAction else P.ink
    Box(modifier.height(48.dp).clip(RoundedCornerShape(corner.coerceAtLeast(0.dp))).background(bg).clickable(role = Role.RadioButton, onClick = pick).semantics { selected = on; contentDescription = info.getValue(m).first }, Alignment.Center) { when (m) {
        SplitMode.Equal -> Glyph(R.drawable.ic_equal, tint = fg); SplitMode.Exact -> Text("1.23", Modifier.clearAndSetSemantics { }, fg, fontSize = with(LocalDensity.current) { 15.dp.toSp() }, fontWeight = FontWeight.SemiBold); SplitMode.Percentage -> Glyph(R.drawable.ic_percent, tint = fg)
        SplitMode.Shares -> Glyph(R.drawable.ic_bar_chart, tint = fg); SplitMode.Adjust -> Text("±", Modifier.clearAndSetSemantics { }, fg, fontSize = with(LocalDensity.current) { 22.dp.toSp() }, fontWeight = FontWeight.Medium); SplitMode.Items -> Glyph(R.drawable.ic_format_list_bulleted, tint = fg)
    } }
}
@Composable private fun Person(f: Form, s: Store, id: String, cents: Long) {
    val d = f.split; val on = id in d.included; val name = s.full(id); var typing by remember { mutableStateOf(false) }; val equal = d.mode == SplitMode.Equal
    // The first change fixes what everyone had, so the others don't shift under you.
    fun change(v: Double) { Haptics.tick(); f.split = d.copy(included = d.people.toSet()).set(id, v) }
    Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).then(if (equal) Modifier.clip(RoundedCornerShape(16.dp)).toggleable(on, role = Role.Checkbox) { if (!on || d.active.size > 1) { Haptics.tick(); f.split = d.copy(included = if (on) d.included - id else d.included + id) } } else Modifier), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Avatar(id, s.name(id)); Column(Modifier.weight(1f)) { Body(name); Rolling(cents.moneyExact(f.currency), cents, MaterialTheme.typography.bodySmall, P.muted) }
        if (equal) Box(Modifier.size(48.dp), Alignment.Center) { Tick(on) } else {
            val v = d.value(id, f.cents); val cash = d.mode == SplitMode.Exact || d.mode == SplitMode.Adjust; val step = if (cash) 5000.0 else if (d.mode == SplitMode.Percentage) 5.0 else 1.0
            val shown = if (cash) v.roundToLong().moneyExact(f.currency) else Division.plain(v) + if (d.mode == SplitMode.Percentage) "%" else ""
            Row(Modifier.background(P.raised, RoundedCornerShape(24.dp)), verticalAlignment = Alignment.CenterVertically) {
                RoundButton(R.drawable.ic_remove, "Less for $name") { change(v - step) }
                Box(Modifier.sizeIn(56.dp, 48.dp).clickable(onClickLabel = "Type an exact value") { typing = true }, Alignment.Center) { Rolling(shown, v.roundToLong(), MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold), P.ink, Modifier.widthIn(max = 96.dp)) }
                RoundButton(R.drawable.ic_add, "More for $name") { change(v + step) }
            }
            if (typing) Ask(name, { typing = false }, "Set", start = if (cash) Amount.text(v.roundToLong()) else Division.plain(v), hint = "0", type = KeyboardType.Decimal) { t -> val n = t.replace(',', '.').toDoubleOrNull() ?: 0.0; change(if (cash) n * 100 else n); null }
        }
    }
}
/** Who had how much of one item: by portions, per cent or an amount, each person their own way. */
@Composable private fun Parts(i: BillItem, people: List<String>, currency: String, s: Store, put: (BillItem) -> Unit) = Column(Modifier.fillMaxWidth()) {
    val total = i.total ?: 0; val (list, gap) = i.amounts(people); val pays = list.toMap(); var menu by remember { mutableStateOf("") }; var typing by remember { mutableStateOf("") }
    fun unit(m: String) = when (m) { "pct" -> "%"; "exact" -> Currency.symbol(currency).trim(); else -> "×" }
    people.filter { it in i.shares }.forEach { p -> key(p) {
        val share = i.shares.getValue(p); val name = s.full(p); val now = pays[p] ?: 0
        fun change(v: ItemShare) { Haptics.tick(); put(i.copy(shares = i.shares + (p to v))) }
        Row(Modifier.fillMaxWidth().heightIn(min = 58.dp).padding(start = 8.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Body(s.first(p)); Rolling(now.moneyExact(currency), now, MaterialTheme.typography.bodySmall, P.muted) }
            Box { Box(Modifier.size(48.dp).clip(CircleShape).background(P.raised).clickable(role = Role.Button) { menu = p }.semantics { contentDescription = "Measure $name by " + when (share.mode) { "pct" -> "per cent"; "exact" -> "amount"; else -> "portions" } }, Alignment.Center) { Body(unit(share.mode), Modifier.clearAndSetSemantics { }, weight = FontWeight.SemiBold) }
                Menu(menu == p, { menu = "" }) { listOf("portion" to "Portions", "pct" to "Per cent", "exact" to "Amount").forEach { (m, label) -> MenuRow(label, chosen = m == share.mode) { menu = ""; if (m != share.mode) change(share.measured(m, now, total)) } } } }
            Row(Modifier.background(P.raised, RoundedCornerShape(24.dp)), verticalAlignment = Alignment.CenterVertically) {
                RoundButton(R.drawable.ic_remove, "Less for $name") { change(share.step(-1.0, total)) }
                Box(Modifier.sizeIn(48.dp, 48.dp).clickable(onClickLabel = "Type an exact value") { typing = p }, Alignment.Center) { Rolling(share.typed, share.value, MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.SemiBold), P.ink, Modifier.widthIn(max = 88.dp)) }
                RoundButton(R.drawable.ic_add, "More for $name") { change(share.step(1.0, total)) }
            }
        }
        if (typing == p) Ask(name, { typing = "" }, "Set", start = share.typed, hint = "0", type = KeyboardType.Decimal) { t -> change(share.set(t.replace(',', '.').toDoubleOrNull() ?: 0.0, total)); null }
    } }
    if (gap != 0L) Body(if (gap > 0) "${gap.moneyExact(currency)} of this isn't shared out yet" else "${(-gap).moneyExact(currency)} more than it cost", Modifier.padding(8.dp), P.owe, FontWeight.SemiBold, 2)
}
@Composable private fun Items(f: Form, s: Store, scan: () -> Unit) {
    val d = f.split; fun put(i: BillItem) { f.split = f.split.copy(items = f.split.items.map { if (it.key == i.key) i else it }) }
    fun put(a: BillAdjustment) { f.split = f.split.copy(adjustments = f.split.adjustments.map { if (it.key == a.key) a else it }) }
    val bill = itemize(d.items, d.adjustments, d.people); var newest by remember { mutableStateOf("") }; var menu by remember { mutableStateOf(false) }; var measuring by remember { mutableStateOf("") }
    // What you type here is the bill, so the expense's amount follows it. A scan keeps the total printed on the paper until a price changes.
    var seen by remember { mutableLongStateOf(bill.total) }
    LaunchedEffect(bill.total) { if (bill.total != seen) { seen = bill.total; if (bill.total > 0) f.amount = Amount.text(bill.total) } }

    if (d.items.isEmpty()) Small("Type in what was on the bill, or scan the receipt. The total adds itself up.", Modifier.padding(vertical = 14.dp), lines = 3, align = TextAlign.Center)
    d.items.forEach { i -> key(i.key) { val what = i.name.ifBlank { "this item" }; Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        val focus = remember { FocusRequester() }
        if (i.key == newest) LaunchedEffect(Unit) { newest = ""; runCatching { focus.requestFocus() } }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
            Field(i.name, { put(i.copy(name = it)) }, "Item", Modifier.weight(1f).focusRequester(focus), caps = KeyboardCapitalization.Sentences); Field(i.totalText, { put(i.copy(totalText = it.replace(',', '.'))) }, "0", Modifier.width(100.dp).semantics { contentDescription = "Price of $what" }, KeyboardType.Decimal, align = TextAlign.End)
            RoundButton(R.drawable.ic_close, "Remove $what", tint = P.muted) { f.split = d.copy(items = d.items - i) }
        }
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) { d.people.forEach { p -> val on = p in i.shares; val a by animateFloatAsState(if (on) 1f else 0.32f, Motion.fade(), label = "face")
            Box(Modifier.size(48.dp).clip(CircleShape).toggleable(on, role = Role.Checkbox) { if (!on || i.shares.size > 1) { Haptics.tick(); put(i.copy(shares = if (on) i.shares - p else i.shares + (p to ItemShare()))) } }.semantics { contentDescription = "${s.first(p)} had $what" }, Alignment.Center) { Avatar(p, s.name(p), 40.dp, Modifier.alpha(a)) } } }
        if (i.shares.size > 1 && (i.total ?: 0) > 0) {
            val open = measuring == i.key; val said = if (i.uneven) "Different shares" else "Equal shares"; val turn by animateFloatAsState(if (open) 180f else 0f, Motion.snap(), label = "turn")
            Row(Modifier.heightIn(min = 48.dp).clip(CircleShape).clickable(role = Role.Button) { Haptics.tick(); measuring = if (open) "" else i.key }.padding(horizontal = 8.dp).semantics(mergeDescendants = true) { contentDescription = "$said of $what" }, Arrangement.spacedBy(4.dp), Alignment.CenterVertically) { Body(said, Modifier.clearAndSetSemantics { }, weight = FontWeight.Medium); Glyph(R.drawable.ic_expand_more, size = 20.dp, modifier = Modifier.rotate(turn)) }
            AnimatedVisibility(open) { Parts(i, d.people, f.currency, s, ::put) }
        }
    } } }
    d.adjustments.forEach { a -> key(a.key) { val percent = a.mode == "pct"; Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
        Field(a.label, { put(a.copy(label = it)) }, "Tax", Modifier.weight(1f)); Field(a.valueText, { put(a.copy(valueText = it.replace(',', '.'))) }, "0", Modifier.width(88.dp).semantics { contentDescription = "${a.label}, ${if (percent) "per cent" else "amount"}" }, KeyboardType.Decimal, align = TextAlign.End)
        Box(Modifier.size(48.dp).clip(CircleShape).background(P.raised).clickable(role = Role.Button) { Haptics.tick(); put(a.copy(mode = if (percent) "amount" else "pct")) }.semantics { contentDescription = if (percent) "Per cent. Switch to an amount" else "Amount. Switch to per cent" }, Alignment.Center) { Body(if (percent) "%" else Currency.symbol(f.currency).trim(), Modifier.clearAndSetSemantics { }, weight = FontWeight.SemiBold) }
        RoundButton(R.drawable.ic_close, "Remove ${a.label}", tint = P.muted) { f.split = d.copy(adjustments = d.adjustments - a) }
    } } }
    Row(Modifier.fillMaxWidth().padding(top = 10.dp), Arrangement.spacedBy(8.dp)) {
        MainButton("Add an item", Modifier.weight(1f), quiet = true, icon = R.drawable.ic_add) { val new = BillItem(shares = d.active.ifEmpty { d.people }.associateWith { ItemShare() }); newest = new.key; f.split = d.copy(items = d.items + new) }
        if (d.items.isNotEmpty()) Box(Modifier.weight(1f)) {
            MainButton("Tax or tip", quiet = true) { menu = true }
            Menu(menu, { menu = false }) { listOf("Tax" to "tax", "Service charge" to "service", "Tip" to "service", "Discount" to "discount").forEach { (label, kind) ->
                MenuRow(label) { Haptics.tick(); menu = false; f.split = f.split.copy(adjustments = f.split.adjustments + BillAdjustment(kind = kind, label = label, mode = if (kind == "discount") "amount" else "pct")) }
            } }
        }
    }
    if (d.items.isEmpty()) MainButton("Scan a receipt", Modifier.padding(top = 8.dp), quiet = true, icon = R.drawable.ic_photo_camera, onClick = scan)
    if (bill.total > 0) Column(Modifier.fillMaxWidth().padding(top = 14.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) { Body("Bill total", Modifier.weight(1f), weight = FontWeight.SemiBold); Body(bill.total.moneyExact(f.currency), weight = FontWeight.SemiBold) }
        d.people.filter { (bill.owed[it] ?: 0) != 0L }.forEach { p -> Row(Modifier.fillMaxWidth().heightIn(min = 38.dp).semantics(mergeDescendants = true) { }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { Avatar(p, s.name(p), 26.dp); Body(s.full(p), Modifier.weight(1f)); Body((bill.owed[p] ?: 0).moneyExact(f.currency)) } }
    }
}
