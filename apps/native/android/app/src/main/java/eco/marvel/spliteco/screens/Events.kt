package eco.marvel.spliteco.screens

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.LocalDate
import kotlin.math.abs
import kotlinx.coroutines.delay
import kotlinx.serialization.json.*

@Composable private fun EventIcon(emoji: String, size: Dp) = Box(Modifier.size(size).background(P.raised, RoundedCornerShape(size * 0.3f)).clearAndSetSemantics { }, Alignment.Center) { Text(emoji, fontSize = (size * 0.5f).fixedSp()) }

/** A group's events: a party, or a day of a trip. An event is a label on the group's expenses; balances stay with the group. */
@Composable fun EventsPage(group: String) {
    val s = LocalStore.current; val nav = LocalNav.current; var adding by remember { mutableStateOf(false) }
    val l = rememberLoad(group, s.data.savedAt) { s.api.get<EventsR>("/splits/groups/$group/events").events }
    Page("Events", onRefresh = { l.again() }, actions = { RoundButton(R.drawable.ic_add, "New event") { adding = true } }) { loaded(l) { all ->
        val today = "${LocalDate.now()}"
        if (all.isEmpty()) item { EmptyNote("Track a party or a trip day", "Make an event, then add expenses to it. You'll see what it cost and who paid. Balances stay with the group.", "New event") { adding = true } }
        listOf("Now and next" to all.filter { !it.isPast(today) }, "Past" to all.filter { it.isPast(today) }).forEach { (title, list) ->
            if (list.isNotEmpty()) item(title) { Heading(title) }
            cells(list, { it.id }) { i, e ->
                val tagged = s.data.expenses.filter { it.eventId == e.id }; val t = EventTotals(tagged, s.myId); val n = maxOf(e.expenseCount, tagged.size)
                Cell(i, list.size, Modifier.animateItem(), { nav.go("event/${e.id}?group=$group") }) {
                    EventIcon(e.emoji, 42.dp); Two(e.name, "${e.days} · " + if (n == 0) "no expenses yet" else if (n == 1) "1 expense" else "$n expenses")
                    t.currency?.let { Body(t.total.moneyShort(it), weight = FontWeight.SemiBold) }
                }
            }
        }
    } }
    if (adding) EventSheet(group, null, { adding = false }) { l.again(); nav.go("event/${it.id}?group=$group") }
}

@Composable fun EventPage(id: String, group: String) {
    val s = LocalStore.current; val nav = LocalNav.current; var menu by remember { mutableStateOf(false) }; var editing by remember { mutableStateOf(false) }; var deleting by remember { mutableStateOf(false) }
    val l = rememberLoad(id, s.data.savedAt) { s.api.get<EventsR>("/splits/groups/$group/events").events }; val e = l.value?.firstOrNull { it.id == id }
    Page("", onRefresh = { l.again() }, actions = { if (e != null) Box {
        RoundButton(R.drawable.ic_more_horiz, "More") { menu = true }
        Menu(menu, { menu = false }) { MenuRow("Edit event", R.drawable.ic_edit) { menu = false; editing = true }; MenuRow("Delete event", R.drawable.ic_delete, danger = true) { menu = false; deleting = true } }
    } }) { loaded(l) {
        if (e == null) { item { EmptyNote("This event isn't here any more", "Someone may have deleted it. Its expenses are still in the group.") }; return@loaded }
        val list = s.data.expenses.filter { it.eventId == id }; val t = EventTotals(list, s.myId); val cur = t.currency ?: s.group(group)?.defaultCurrency ?: Currency.preferred; val me = t.person(s.myId)
        item("head") { Row(Modifier.fillMaxWidth().padding(16.dp, 8.dp).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
            EventIcon(e.emoji, 56.dp); Column { Text(e.name, color = P.ink, style = MaterialTheme.typography.headlineMedium); Small(e.days) }
        } }
        item("sums") { Row(Modifier.padding(12.dp, 8.dp).fillMaxWidth().background(P.card, RoundedCornerShape(20.dp)).padding(vertical = 14.dp)) {
            listOf("Total" to t.total, "Your share" to me.share, "You paid" to me.paid).forEach { (label, cents) ->
                Column(Modifier.weight(1f).padding(horizontal = 4.dp).semantics(mergeDescendants = true) {}, horizontalAlignment = Alignment.CenterHorizontally) { Body(cents.moneyShort(cur), weight = FontWeight.SemiBold); Small(label, align = TextAlign.Center, lines = 2) } }
        }; if (t.mixed) Small("These add up $cur expenses only.", Modifier.padding(28.dp, 4.dp), lines = 2) }
        if (t.people.isNotEmpty()) item("people") { Heading("By person") }
        cells(t.people, { "p-${it.id}" }) { i, p -> Cell(i, t.people.size) {
            Avatar(p.id, s.name(p.id)); Two(if (p.id == s.myId) "You" else s.name(p.id), "Paid ${p.paid.moneyShort(cur)}, share ${p.share.moneyShort(cur)}")
            Body(if (p.net == 0L) "even" else (if (p.net > 0) "+" else "−") + abs(p.net).moneyShort(cur), color = if (p.net == 0L) P.muted else P.money(p.net), weight = FontWeight.SemiBold)
        } }
        if (list.isEmpty()) item { EmptyNote("No expenses yet", "Add one here, or pick this event when you add or edit an expense.") } else feed(s, list, emptyList(), emptyList(), "event")
    } }
    if (editing && e != null) EventSheet(group, e, { editing = false }) { l.again() }
    if (deleting && e != null) Ask("Delete “${e.name}”?", { deleting = false }, "Delete event", "Its expenses stay in the group.", danger = true) {
        s.attempt { s.api.run("DELETE", "/splits/events/$id"); Haptics.success(); nav.back(); s.say("Event deleted"); s.refresh() }; null
    }
}

/** New event, or changes to one. */
@Composable fun EventSheet(group: String, event: GroupEvent?, close: () -> Unit, saved: (GroupEvent) -> Unit) = Sheet(if (event == null) "New event" else "Edit event", close) { hide ->
    val s = LocalStore.current
    var name by rememberSaveable { mutableStateOf(event?.name ?: "") }; var emoji by rememberSaveable { mutableStateOf(event?.emoji ?: eventIcons[0]) }
    var start by rememberSaveable { mutableStateOf(event?.startDate ?: "${LocalDate.now()}") }; var end by rememberSaveable { mutableStateOf(event?.endDate) }
    var picking by remember { mutableStateOf("") }; var busy by remember { mutableStateOf(false) }; val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (event == null) { delay(300); runCatching { focus.requestFocus() } } }
    fun save() {
        if (busy || name.isBlank()) return
        busy = true
        s.attempt({ busy = false; Haptics.error() }) {
            // A null end date is what takes one away.
            val b = buildJsonObject { put("name", name.trim()); put("emoji", emoji); put("startDate", start); put("endDate", end?.takeIf { it > start }) }
            val e = (if (event == null) s.api.send<EventR>("POST", "/splits/groups/$group/events", b) else s.api.send<EventR>("PATCH", "/splits/events/${event.id}", b)).event
            Haptics.success(); hide(); saved(e)
        }
    }
    Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 12.dp).navigationBarsPadding(), Arrangement.spacedBy(14.dp)) {
        Field(name, { name = it }, "Name the event", Modifier.focusRequester(focus), caps = KeyboardCapitalization.Sentences)
        Row(Modifier.horizontalScroll(rememberScrollState()), Arrangement.spacedBy(6.dp)) { (eventIcons + if (emoji in eventIcons) emptyList() else listOf(emoji)).distinct().forEach { x -> val on = x == emoji
            Box(Modifier.size(48.dp).clip(RoundedCornerShape(14.dp)).background(if (on) P.raised else Color.Transparent).border(2.dp, if (on) P.action else Color.Transparent, RoundedCornerShape(14.dp)).clickable(role = Role.RadioButton) { Haptics.tick(); emoji = x }.semantics { selected = on }, Alignment.Center) { Text(x, fontSize = 24.dp.fixedSp()) } } }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Chip("Starts ${Day.label(Day.date(start))}", icon = R.drawable.ic_calendar_today) { picking = "start" }
            Chip(end?.let { "Ends ${Day.label(Day.date(it))}" } ?: "Add an end day") { picking = "end" }
            if (end != null) RoundButton(R.drawable.ic_close, "One day only", tint = P.muted) { end = null }
        }
        MainButton("Save", enabled = name.isNotBlank(), busy = busy) { save() }
    }
    if (picking == "start") DayPicker(Day.date(start), { picking = "" }) { start = "$it"; if ((end ?: start) < start) end = null }
    if (picking == "end") DayPicker(Day.date(end ?: start), { picking = "" }) { if ("$it" < start) s.say("The last day can't be before the first") else end = "$it" }
}
