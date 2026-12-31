package eco.marvel.spliteco.screens

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.focus.*
import androidx.compose.ui.geometry.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlin.math.*
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.launch

// The quick look

/** How far Home has slid aside. [x] is in pixels, up to [width]: all of the screen but a strip of Home. */
class Peek(private val scope: CoroutineScope) {
    val x = Animatable(0f).apply { updateBounds(lowerBound = 0f) }
    var width by mutableFloatStateOf(1f)
    var open by mutableStateOf(false); private set
    val showing get() = open || x.value > 0f
    val part get() = (x.value / width).coerceIn(0f, 1f)
    /** At once: a late one would cancel the spring that follows the finger. */
    fun drag(by: Float) { scope.launch(start = CoroutineStart.UNDISPATCHED) { x.snapTo((x.value + by).coerceIn(0f, width)) } }
    fun settle(to: Boolean, speed: Float = 0f) { open = to; scope.launch { x.animateTo(if (to) width else 0f, if (Motion.still) tween(300, easing = LinearEasing) else if (to) spring(0.86f, 240f) else Motion.page(), speed) } }
}
@Composable fun rememberPeek(): Peek { val scope = rememberCoroutineScope(); return remember { Peek(scope) } }

/** Home, its bar and the Add button move as one card, with the quick look underneath. The graph and lists keep their own sideways moves. */
@Composable fun SlidesAside(p: Peek, enabled: Boolean, content: @Composable BoxScope.() -> Unit) {
    val d = LocalDensity.current; val strip = with(d) { 52.dp.toPx() }
    LaunchedEffect(enabled) { if (!enabled && p.showing) p.settle(false) }
    Box(Modifier.fillMaxSize().onSizeChanged { val w = (it.width - strip).coerceAtLeast(1f); val was = p.open && p.width != w; p.width = w; if (was) p.settle(true) }
        .draggable(rememberDraggableState { p.drag(it) }, Orientation.Horizontal, enabled || p.open, startDragImmediately = p.x.isRunning, onDragStopped = { v -> p.settle(opensAfter(p.x.value / d.density, p.width / d.density, v / d.density), v) })) {
        if (p.showing) QuickLook(p, Modifier.fillMaxHeight().width(with(d) { p.width.toDp() }))
        Box(Modifier.fillMaxSize().graphicsLayer {
            val t = p.part
            // With animations off nothing slides: it fades over to where it goes.
            if (Motion.still) { translationX = if (t > 0.5f) p.width else 0f; alpha = abs(2 * t - 1) } else translationX = p.x.value
            if (t > 0) { shape = RoundedCornerShape(32.dp * t); clip = true; shadowElevation = 14.dp.toPx() * t }
        }.background(P.page)) {
            Box(Modifier.fillMaxSize().then(if (p.open) Modifier.clearAndSetSemantics { } else Modifier), content = content)
            if (p.showing) Box(Modifier.matchParentSize().drawBehind { drawRect(Color.Black, alpha = 0.08f * p.part) }.then(if (p.open) Modifier.clickable(null, null, onClickLabel = "Back to Home") { p.settle(false) }.semantics { contentDescription = "Back to Home"; role = Role.Button } else Modifier))
        }
    }
    BackHandler(p.open) { p.settle(false) }
}

private val Store.main get() = standing?.currency ?: Currency.preferred
/** The oldest day on this phone, when its list was cut short. */
private val Store.loadedFrom get() = if (data.expenses.size < 100) null else data.expenses.minOf { it.expenseDate.take(10) }

/** Five seconds of figures: the last 30 days, your share, your main currency. */
@Composable private fun QuickLook(p: Peek, modifier: Modifier) {
    val s = LocalStore.current; val nav = LocalNav.current; val currency = s.main; val title = remember { FocusRequester() }
    val f = remember(s.counted, currency) { figures(s.counted, s.myId, Question(SpendRange.M1, currency), s.personal?.id, s.loadedFrom) }
    LaunchedEffect(p.open) { if (p.open) runCatching { title.requestFocus() } }
    fun full(c: Category? = null) = nav.go("insights?range=${SpendRange.M1.name}&category=${c?.id.orEmpty()}")
    Column(modifier.graphicsLayer { val t = if (Motion.still) 1f else p.part; translationX = -46.dp.toPx() * (1 - t); val z = 0.93f + 0.07f * t; scaleX = z; scaleY = z; alpha = 0.25f + 0.75f * t }
        .then(if (p.open) Modifier else Modifier.clearAndSetSemantics { }).verticalScroll(rememberScrollState()).systemBarsPadding().padding(20.dp)) {
        Text("The last 30 days", Modifier.focusRequester(title).focusable().semantics { heading() }, P.ink, style = MaterialTheme.typography.titleLarge)
        Small("Your share", Modifier.padding(top = 22.dp))
        Rolling(f.total.moneyExact(currency), f.total, MaterialTheme.typography.displayMedium, P.ink)
        f.before?.let { Compared(f.total, it, SpendRange.M1, currency) }
        if (f.count == 0) { Body("Nothing spent in the last 30 days.", Modifier.padding(top = 28.dp), P.muted, lines = 2); return@Column }
        Row(Modifier.padding(top = 22.dp, bottom = 10.dp).fillMaxWidth().height(12.dp).clip(CircleShape).clearAndSetSemantics { }, Arrangement.spacedBy(2.dp)) { f.categories.forEach { (c, t) -> Box(Modifier.weight(max(t.cents.toFloat() / f.total, 0.01f)).fillMaxHeight().background(c.color())) } }
        f.categories.take(3).forEach { (c, t) -> Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { full(c) }.heightIn(min = 48.dp).padding(horizontal = 4.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            Box(Modifier.size(10.dp).background(c.color(), CircleShape)); Body(c.label, Modifier.weight(1f)); Body(t.cents.moneyShort(currency), weight = FontWeight.SemiBold)
        } }
        f.categories.drop(3).let { l -> if (l.isNotEmpty()) Small("${l.size} more ${if (l.size == 1) "category" else "categories"}, ${l.sumOf { it.second.cents }.moneyShort(currency)}", Modifier.padding(horizontal = 4.dp, vertical = 6.dp)) }
        f.rows.firstOrNull()?.let { r ->
            Small("Biggest expense", Modifier.padding(top = 20.dp, bottom = 4.dp))
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { nav.go("expense/${r.e.id}", "quick") }.heightIn(min = 56.dp).padding(horizontal = 4.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { CategoryDisc(r.e.category, 38.dp); Body(r.e.description, Modifier.weight(1f)); Body(r.cents.moneyShort(currency), weight = FontWeight.SemiBold) }
        }
        MainButton("See full insights", Modifier.padding(top = 24.dp)) { full() }
    }
}
/** "₹3,548 more than the 30 days before". The words carry the direction, and the arrow repeats it. */
@Composable private fun Compared(total: Long, b: Before, range: SpendRange, currency: String) {
    val by = total - b.cents
    Row(Modifier.padding(top = 4.dp), Arrangement.spacedBy(6.dp)) {
        Glyph(if (by > 0) R.drawable.ic_trending_up else if (by < 0) R.drawable.ic_trending_down else R.drawable.ic_equal, size = 20.dp, tint = P.ink)
        Small(if (by == 0L) "The same as ${range.beforeWords(b)}" else "${abs(by).moneyShort(currency)} ${if (by > 0) "more" else "less"} than ${range.beforeWords(b)}", color = P.ink, lines = 3)
    }
}

// The full view

private val words = listOf("the last 30 days", "the last 3 months", "the last 6 months", "the last 12 months", "all time")
private fun times(n: Int) = "$n ${if (n == 1) "expense" else "expenses"}"
private val keep = listSaver<Filters, String>({ listOf(it.group.orEmpty(), it.person.orEmpty(), it.category?.id.orEmpty(), if (it.whole) "1" else "") }, { Filters(it[0].ifEmpty { null }, it[1].ifEmpty { null }, category(it[2]), it[3] == "1") })
private fun category(id: String) = Category.entries.firstOrNull { it.id == id }

@OptIn(ExperimentalLayoutApi::class)
@Composable fun InsightsPage(startRange: String, startGroup: String, startCategory: String) {
    val s = LocalStore.current; val nav = LocalNav.current; val personalId = s.personal?.id
    var range by rememberSaveable { mutableStateOf(SpendRange.entries.firstOrNull { it.name == startRange } ?: SpendRange.M1) }
    var by by rememberSaveable(stateSaver = keep) { mutableStateOf(Filters(startGroup.ifEmpty { null }, category = category(startCategory))) }
    var personal by rememberSaveable { mutableStateOf(true) }; var picked by rememberSaveable { mutableStateOf<String?>(null) }; var filtering by rememberSaveable { mutableStateOf(false) }
    // The server's figures for each question asked so far. Without them the phone's own sums stand in.
    val answers = remember { mutableStateMapOf<Question, Insights>() }; val refused = remember { mutableStateMapOf<Question, Unit>() }
    val money = answers.values.lastOrNull()?.currencies?.takeIf { it.isNotEmpty() } ?: remember(s.counted, by.whole) { currencies(s.counted, s.myId, by.whole) }
    val currency = picked?.takeIf { it in money } ?: s.main.takeIf { it in money || money.isEmpty() } ?: money[0]
    val q = Question(range, currency, personal, by)
    LaunchedEffect(q, s.data.savedAt) {
        try { val r = s.api.get<InsightsR>("/splits/insights", q.params()).insights; if (r.figures(q) == null) refused[q] = Unit else { answers[q] = r; refused -= q } }
        catch (e: CancellationException) { throw e } catch (e: Exception) { refused[q] = Unit }
    }
    val phone = remember(s.counted, q, s.data.savedAt) { figures(s.counted, s.myId, q, personalId, s.loadedFrom) }
    val served = answers[q]?.figures(q); val f = served ?: phone; val asking = served == null && q !in refused; val from = s.loadedFrom
    val short = served == null && from != null && (f.span.from ?: "") < from
    val hasPersonal = remember(s.counted, personalId) { s.counted.any { it.isPersonal(s.myId, personalId) } } || answers.values.any { it.hasPersonal }

    val asked = "$q"; var column by rememberSaveable(asked) { mutableStateOf<String?>(null) }; var listed by rememberSaveable(asked) { mutableStateOf(false) }
    var allCategories by rememberSaveable(asked) { mutableStateOf(false) }; var allGroups by rememberSaveable(asked) { mutableStateOf(false) }; var allPeople by rememberSaveable(asked) { mutableStateOf(false) }; var allLargest by rememberSaveable(asked) { mutableStateOf(false) }
    val columns = remember(f, range) { spendColumns(f, range.byWeek) }; val on = columns.firstOrNull { it.from == column }
    val inside = rows(s, q, on?.takeIf { listed }?.let { Span(it.from, it.to) }, served != null, phone); val largest = rows(s, q, f.span, served != null, phone)
    fun name(group: String?) = if (group == null) "No group" else if (group == personalId || group.startsWith("grp_personal_")) "Personal" else s.group(group)?.name
    fun narrow(to: Filters) { Haptics.tick(); by = to }

    Page("Insights", onRefresh = {}) {
        item("range") { Segments(SpendRange.entries, range, { it.label }, Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) { range = it } }
        item("filters") { FlowRow(Modifier.fillMaxWidth().padding(horizontal = 16.dp), Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
            Chip("Filters", icon = R.drawable.ic_tune) { filtering = true }
            val set = listOfNotNull(by.group?.let { (name(it) ?: "One group") to by.copy(group = null) }, by.person?.let { s.name(it) to by.copy(person = null) }, by.category?.let { it.label to by.copy(category = null) }, if (by.whole) "Whole bills" to by.copy(whole = false) else null)
            set.forEach { (label, without) -> Box(Modifier.semantics(mergeDescendants = true) { stateDescription = "Tap to clear" }) { Chip(label, true, R.drawable.ic_close) { narrow(without) } } }
            if (!personal && hasPersonal && by.group == null) Chip("Without Personal", true, R.drawable.ic_close) { Haptics.tick(); personal = true }
            if (set.isEmpty() && (personal || !hasPersonal || by.group != null)) Small("Nothing filtered", Modifier.padding(start = 4.dp))
        } }
        if (asking && f.allCount == 0) item("wait") { Skeleton(4) }
        else if (f.allCount == 0 && !by.any) item("none") { EmptyNote("Nothing to add up yet", "Add an expense and this page shows where your money goes.") }
        else {
            item("total") { Column(Modifier.padding(16.dp, 12.dp).alpha(if (asking && short) 0.5f else 1f)) {
                val where = listOfNotNull(by.category?.let { "on ${it.label}" }, by.group?.let { "in ${name(it) ?: "this group"}" }, by.person?.let { "with ${s.name(it)}" })
                Small("${(listOf(if (by.whole) "Whole bills" else "Your share") + where).joinToString(" ")}, ${words[range.ordinal]}", lines = 2)
                Rolling(f.total.moneyExact(currency), f.total, MaterialTheme.typography.displayMedium, P.ink)
                f.before?.let { Compared(f.total, it, range, currency) }
                if (f.count > 0) Small("${times(f.count)} · ${f.perDay().moneyShort(currency)} a day", Modifier.padding(top = 4.dp))
                if (!asking && short) Small("Adds up the newest 100 expenses on this phone, back to ${Day.label(Day.date(from!!))}. The rest needs a connection.", Modifier.padding(top = 8.dp), lines = 3)
            } }
            if (f.count == 0) item("empty") { Column(Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Body(if (by.any) "No expenses match these filters." else "Nothing spent here. Try a longer range.", color = P.muted, lines = 3, align = androidx.compose.ui.text.style.TextAlign.Center); if (by.any) LinkButton("Clear filters") { narrow(Filters()) }
            } }
            else item("time") { Column {
                val average = if (columns.isEmpty()) 0 else columns.sumOf { it.cents } / columns.size
                Heading(if (range.byWeek) "By week" else "By month")
                Column(Modifier.padding(horizontal = 16.dp)) {
                    Body(on?.let { "${it.title(range.byWeek)} · ${it.cents.moneyShort(currency)}" } ?: "${average.moneyShort(currency)} on average", weight = FontWeight.SemiBold)
                    Columns(columns, on, range.byWeek, currency) { c -> if (c?.from != column) { if (c != null) Haptics.point(); column = c?.from; if (c == null) listed = false } }
                    if (on != null && on.count > 0) LinkButton(if (listed) "Hide them" else if (on.count == 1) "See this expense" else "See these ${on.count} expenses", Modifier.offset(x = (-12).dp)) { listed = !listed }
                }
            } }
            if (listed && on != null) cells(inside, { "in-${it.e.id}" }) { i, r -> Spent(r, i, inside.size, "column", currency) }
            if (f.categories.isNotEmpty()) {
                item("ring") { Column {
                    Heading("By category"); val chosen = f.categories.firstOrNull { it.first == by.category }
                    Box(Modifier.fillMaxWidth().padding(vertical = 8.dp), Alignment.Center) { Ring(f.categories, by.category) { c -> narrow(by.copy(category = c.takeIf { it != by.category })) }
                        Column(Modifier.widthIn(max = 160.dp), horizontalAlignment = Alignment.CenterHorizontally) { val c = chosen?.second?.cents ?: f.total; Small(chosen?.first?.label ?: "Total"); Rolling(c.moneyWhole(currency), c, MaterialTheme.typography.headlineSmall.copy(fontSize = 26.sp), P.ink) } }
                } }
                val whole = f.categories.sumOf { it.second.cents }; val shown = if (allCategories) f.categories else firstWith(f.categories, 4) { it.first == by.category }
                cells(shown, { "c-${it.first}" }) { i, (c, t) -> Cell(i, shown.size, Modifier.semantics { selected = by.category == c }, { narrow(by.copy(category = c.takeIf { it != by.category })) }) {
                    CategoryDisc(c, 38.dp); Two(c.label, percent(t.cents, whole), if (by.category == c) FontWeight.SemiBold else null); Body(t.cents.moneyShort(currency), weight = FontWeight.SemiBold) } }
                if (shown.size < f.categories.size) item("more-c") { LinkButton("See all ${f.categories.size} categories", Modifier.padding(horizontal = 12.dp)) { allCategories = true } }
            }
            if (f.count > 0) {
                if (by.group == null && f.groups.size > 1) {
                    item("groups") { Heading("By group") }; val shown = if (allGroups) f.groups else f.groups.take(3); val most = f.groups[0].second.cents
                    cells(shown, { "g-${it.first}" }) { i, (g, t) -> Bar(i, shown.size, name(g) ?: "A group you left", times(t.count), t.cents, most, currency, null, if (g != null && name(g) != null) ({ narrow(by.copy(group = g)) }) else null) }
                    if (shown.size < f.groups.size) item("more-g") { LinkButton("See all ${f.groups.size} groups", Modifier.padding(horizontal = 12.dp)) { allGroups = true } }
                }
                if (by.person == null && f.people.isNotEmpty()) {
                    item("people") { Heading("Who you split with") }; val shown = if (allPeople) f.people else f.people.take(3); val most = f.people[0].second.cents
                    cells(shown, { "p-${it.first}" }) { i, (p, t) -> Bar(i, shown.size, s.name(p), "${times(t.count)} together", t.cents, most, currency, p) { narrow(by.copy(person = p)) } }
                    if (shown.size < f.people.size) item("more-p") { LinkButton("See all ${f.people.size} people", Modifier.padding(horizontal = 12.dp)) { allPeople = true } }
                    item("people-note") { Small("${if (by.whole) "The whole bills" else "Your share"} of the expenses you were in together. One expense counts for each person in it.", Modifier.padding(horizontal = 28.dp, vertical = 8.dp), lines = 3) }
                }
                item("largest") { Heading("Largest expenses") }; val shown = if (allLargest) largest else largest.take(5)
                cells(shown, { "l-${it.e.id}" }) { i, r -> Spent(r, i, shown.size, "largest", currency) }
                if (!allLargest && f.count > 5) item("more-l") { LinkButton(if (f.count > LIST) "See the largest $LIST" else "See all ${f.count} expenses", Modifier.padding(horizontal = 12.dp)) { allLargest = true } }
            }
        }
    }
    if (filtering) FilterSheet(s, by, ::narrow, f, if (asking && short) null else f, money, currency, { Haptics.tick(); picked = it }, if (hasPersonal) personal else null, { personal = it }) { filtering = false }
}
/** The most expenses one list asks for. */
private const val LIST = 100
/** What was added up, largest first: asked of the server, which goes further back, with this phone's own until it answers. */
@Composable private fun rows(s: Store, q: Question, days: Span?, served: Boolean, phone: Figures): List<Counted> {
    var got by remember(q, days) { mutableStateOf<List<Counted>?>(null) }
    LaunchedEffect(q, days, served, s.data.savedAt) { if (days != null && served) try { got = s.api.get<ExpensesR>("/splits/expenses", q.list(days, LIST)).expenses.map { Counted(it, it.counts(s.myId, q.by.whole)) }.filter { it.cents > 0 } } catch (e: CancellationException) { throw e } catch (_: Exception) { } }
    return if (days == null) emptyList() else got ?: phone.rows.filter { it.day in days }
}
/** The first few, always with the chosen one among them. */
private fun <T> firstWith(l: List<T>, n: Int, chosen: (T) -> Boolean): List<T> { val it = l.drop(n).firstOrNull(chosen); return if (it == null) l.take(n) else l.take(n - 1) + it }
private fun SpendColumn.title(week: Boolean): String { val a = LocalDate.parse(from); val b = LocalDate.parse(to); return if (!week) a.format(DateTimeFormatter.ofPattern("MMMM yyyy")) else if (from == to) Day.label(a) else "${a.format(DateTimeFormatter.ofPattern("d MMM"))} – ${b.format(DateTimeFormatter.ofPattern("d MMM"))}" }

@Composable private fun Spent(r: Counted, i: Int, n: Int, from: String, currency: String) { val s = LocalStore.current; val nav = LocalNav.current
    Cell(i, n, Modifier.morph("expense/${r.e.id}/$from", 20.dp), { nav.go("expense/${r.e.id}", from) }) { CategoryDisc(r.e.category, 38.dp); Two(r.e.description, listOfNotNull(Day.label(Day.date(r.e.expenseDate)), s.group(r.e.groupId)?.name).joinToString(" · ")); Body(r.cents.moneyShort(currency), weight = FontWeight.SemiBold) }
}
/** A name, what was spent and a bar against the biggest. Without [go] it only says so. */
@Composable private fun Bar(i: Int, n: Int, name: String, detail: String, cents: Long, most: Long, currency: String, person: String?, go: (() -> Unit)?) = Cell(i, n, onClick = go) {
    if (person != null) Avatar(person, name, 38.dp)
    Column(Modifier.weight(1f), Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) { Body(name, Modifier.weight(1f)); Body(cents.moneyShort(currency), weight = FontWeight.SemiBold) }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Box(Modifier.weight(1f).height(4.dp).background(P.raised, CircleShape)) { Box(Modifier.fillMaxWidth(max(0.02f, cents.toFloat() / max(most, 1))).fillMaxHeight().background(P.ink, CircleShape)) }; Small(detail) }
    }
}

/** A finger slides along them; tapping the chosen one lets go. */
@Composable private fun Columns(all: List<SpendColumn>, on: SpendColumn?, week: Boolean, currency: String, pick: (SpendColumn?) -> Unit) {
    if (all.isEmpty()) return
    val choose by rememberUpdatedState(pick); val chosen by rememberUpdatedState(on); val ink = P.ink; val quiet = P.strong; val n = all.size; val at = all.indexOf(on)
    val grown = remember(all) { Animatable(if (Motion.still) 1f else 0f) }; LaunchedEffect(all) { grown.animateTo(1f, Motion.page()) }
    fun label(c: SpendColumn) = LocalDate.parse(c.from).format(DateTimeFormatter.ofPattern(if (week) "d MMM" else if (n > 12) "MMM yyyy" else "MMM"))
    Canvas(Modifier.fillMaxWidth().padding(top = 12.dp).height(132.dp)
        .pointerInput(all) { detectHorizontalDragGestures(onDragStart = { choose(all[(it.x / size.width * n).toInt().coerceIn(0, n - 1)]) }) { c, _ -> c.consume(); choose(all[(c.position.x / size.width * n).toInt().coerceIn(0, n - 1)]) } }
        .pointerInput(all) { detectTapGestures { val c = all[(it.x / size.width * n).toInt().coerceIn(0, n - 1)]; choose(if (c == chosen) null else c) } }
        .semantics { contentDescription = if (week) "Spending by week" else "Spending by month"; stateDescription = on?.let { "${it.title(week)}, ${it.cents.moneyShort(currency)}, ${times(it.count)}" } ?: "Nothing chosen"
            if (n > 1) { progressBarRangeInfo = ProgressBarRangeInfo(max(at, 0).toFloat(), 0f..(n - 1f), max(n - 2, 0)); setProgress { v -> choose(all[v.roundToInt().coerceIn(0, n - 1)]); true } } }) {
        val step = size.width / n; val gap = min(step * 0.25f, 8.dp.toPx()); val top = max(all.maxOf { it.cents }, 1).toFloat()
        all.forEachIndexed { i, c -> val h = max(c.cents / top * size.height * grown.value, 2.dp.toPx()); val r = min(6.dp.toPx(), (step - gap) / 2)
            val bar = Path().apply { addRoundRect(RoundRect(Rect(Offset(i * step + gap / 2, size.height - h), Size(step - gap, h)), CornerRadius(min(r, h)), CornerRadius(min(r, h)))) }
            drawPath(bar, if (c.cents == 0L) quiet else ink, alpha = if (at < 0 || at == i) 1f else 0.3f) }
    }
    Row(Modifier.fillMaxWidth().padding(top = 6.dp).clearAndSetSemantics { }, Arrangement.SpaceBetween) { (if (n < 3) all else listOf(all[0], all[n / 2], all[n - 1])).forEach { Small(label(it)) } }
}

/** 236 across; the chosen slice grows and the rest step back. */
@Composable private fun Ring(all: List<Pair<Category, Tally>>, on: Category?, pick: (Category) -> Unit) {
    val total = max(all.sumOf { it.second.cents }, 1).toFloat(); val slices = all.map { (c, t) -> Triple(c, t.cents / total * 360, c.color()) }
    val grown = slices.map { (c, _, _) -> key(c) { animateFloatAsState(if (on == c) 1f else 0f, Motion.menu(), label = "slice") } }; val dim = slices.map { (c, _, _) -> key(c) { animateFloatAsState(if (on == null || on == c) 1f else 0.35f, Motion.fade(), label = "dim") } }
    val choose by rememberUpdatedState(pick)
    Canvas(Modifier.size(236.dp).clearAndSetSemantics { }.pointerInput(all) { detectTapGestures { p ->
        val x = p.x - size.width / 2; val y = p.y - size.height / 2; if (hypot(x, y) < size.width * 0.28f) return@detectTapGestures
        val a = (Math.toDegrees(atan2(y, x).toDouble()).toFloat() + 450) % 360; var run = 0f; slices.firstOrNull { run += it.second; a <= run }?.let { choose(it.first) }
    } }) {
        val gap = if (slices.size > 1) 1.6f else 0f; var at = -90f
        slices.forEachIndexed { i, (_, sweep, colour) -> val w = (26 + 8 * grown[i].value).dp.toPx(); val r = size.width / 2 - 17.dp.toPx()
            drawArc(colour.copy(alpha = dim[i].value.coerceIn(0f, 1f)), at + gap / 2, (sweep - gap).coerceAtLeast(0.6f), false, Offset(center.x - r, center.y - r), Size(r * 2, r * 2), style = Stroke(w)); at += sweep }
    }
}

private enum class Kind(val title: String, val none: String) { Group("Group", "All groups"), Person("Person", "Everyone"), Category("Category", "All categories") }
private class FilterChoice(val id: String, val name: String, val cents: Long)

/** Group, person and category each open their own list inside the same sheet. The page behind follows every change. */
@Composable private fun FilterSheet(s: Store, by: Filters, set: (Filters) -> Unit, f: Figures, shows: Figures?, money: List<String>, currency: String, setCurrency: (String) -> Unit, personal: Boolean?, setPersonal: (Boolean) -> Unit, close: () -> Unit) {
    var list by remember { mutableStateOf<Kind?>(null) }; var find by remember(list) { mutableStateOf("") }
    fun choices(k: Kind) = when (k) {
        Kind.Group -> s.data.groups.map { g -> FilterChoice(g.id, if (g.id == s.personal?.id) "Personal" else g.name, f.groups.firstOrNull { it.first == g.id }?.second?.cents ?: 0) }
        Kind.Person -> s.people.map { p -> FilterChoice(p.userId, p.displayName, f.people.firstOrNull { it.first == p.userId }?.second?.cents ?: 0) }
        Kind.Category -> eco.marvel.spliteco.core.Category.entries.map { c -> FilterChoice(c.id, c.label, f.categories.firstOrNull { it.first == c }?.second?.cents ?: 0) }
    }.sortedWith(compareByDescending<FilterChoice> { it.cents }.thenBy { it.name.lowercase() })
    fun chosen(k: Kind) = when (k) { Kind.Group -> by.group; Kind.Person -> by.person; Kind.Category -> by.category?.id }
    fun choose(k: Kind, id: String?) { set(when (k) { Kind.Group -> by.copy(group = id); Kind.Person -> by.copy(person = id); Kind.Category -> by.copy(category = id?.let(::category)) }); list = null }
    Sheet(list?.title ?: "Filters", close) { hide ->
        val k = list; BackHandler(k != null) { list = null }
        if (k != null) {
            LinkButton("All filters", Modifier.padding(horizontal = 10.dp)) { Haptics.tick(); list = null }; val all = choices(k)
            if (all.size > 8) Field(find, { find = it }, "Find a ${k.title.lowercase()}", Modifier.padding(horizontal = 20.dp, vertical = 6.dp), end = if (find.isEmpty()) null else ({ RoundButton(R.drawable.ic_close, "Clear", tint = P.muted) { find = "" } }))
            val hits = all.filter { it.name.contains(find.trim(), true) }
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 460.dp), contentPadding = PaddingValues(bottom = 24.dp)) {
                if (find.isBlank()) item("none") { Cell(onClick = { choose(k, null) }, modifier = Modifier.semantics { selected = chosen(k) == null }) { Body(k.none, Modifier.weight(1f)); if (chosen(k) == null) Glyph(R.drawable.ic_check) } }
                items(hits, { it.id }) { c -> val on = chosen(k) == c.id; Cell(onClick = { choose(k, c.id) }, modifier = Modifier.semantics { selected = on }) {
                    if (k == Kind.Person) Avatar(c.id, c.name, 36.dp) else if (k == Kind.Category) CategoryDisc(category(c.id)!!, 36.dp) else s.group(c.id)?.let { GroupTile(it.type, 36.dp) }
                    Body(c.name, Modifier.weight(1f), weight = if (on) FontWeight.SemiBold else null); if (c.cents > 0) Body(c.cents.moneyShort(currency), color = P.muted); if (on) Glyph(R.drawable.ic_check)
                } }
                if (hits.isEmpty()) item("no") { Small("No matches", Modifier.padding(28.dp, 16.dp)) }
            }
        } else Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 20.dp)) {
            Kind.entries.forEach { x -> val id = chosen(x); Cell(onClick = { Haptics.tick(); list = x }) { Body(x.title, Modifier.weight(1f)); Body(if (id == null) x.none else choices(x).firstOrNull { it.id == id }?.name ?: "1 chosen", Modifier.widthIn(max = 200.dp), if (id == null) P.muted else P.ink, if (id == null) null else FontWeight.SemiBold); Glyph(R.drawable.ic_chevron_right, tint = P.muted) } }
            Column(Modifier.padding(horizontal = 28.dp, vertical = 8.dp), Arrangement.spacedBy(6.dp)) { Small("Count"); Segments(listOf(false, true), by.whole, { if (it) "Whole bills" else "My share" }) { set(by.copy(whole = it)) } }
            if (money.size > 1) { var open by remember { mutableStateOf(false) }; Box { Cell(onClick = { open = true }) { Body("Currency", Modifier.weight(1f)); Body(currency, weight = FontWeight.SemiBold); Glyph(R.drawable.ic_expand_more, tint = P.muted) }
                Menu(open, { open = false }) { money.forEach { c -> MenuRow(c, chosen = c == currency) { open = false; setCurrency(c) } } } } }
            if (personal != null) Cell { Column(Modifier.weight(1f)) { Body("Include Personal"); if (by.group != null) Small("One group is chosen") }; Toggle(personal || by.group != null, by.group == null, change = setPersonal) }
            Row(Modifier.padding(horizontal = 20.dp, vertical = 12.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                if (by.any) LinkButton("Clear filters") { set(Filters()) }
                MainButton(if (shows == null) "Show" else if (shows.count == 0) "No expenses match" else "Show ${times(shows.count)}, ${shows.total.moneyShort(currency)}", Modifier.weight(1f)) { hide() }
            }
        }
    }
}
