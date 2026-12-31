package eco.marvel.spliteco.screens

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.*
import androidx.core.content.ContextCompat
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.text.Collator
import kotlinx.coroutines.*

/** A row of the sheet. [ticked] is null where a tap chooses and closes. */
private class Choice(val key: String, val title: String, val sub: String?, val ticked: Boolean? = null, val now: Boolean = false, val picture: @Composable () -> Unit, val act: () -> Unit)
private class Part(val title: String?, val rows: List<Choice>, val more: Pair<String, () -> Unit>? = null)

/** Up to three faces on top of each other. */
@Composable fun Faces(people: List<Pair<String, String>>, size: Dp) = Row(Modifier.clearAndSetSemantics { }, Arrangement.spacedBy(-size / 3)) {
    people.take(3).forEach { (id, name) -> Avatar(id, name, size, Modifier.border(2.dp, P.card, CircleShape)) }
}

private fun count(n: Int, one: String, many: String) = "$n ${if (n == 1) one else many}"
private fun day(iso: String) = Day.label(Day.date(iso)).let { if (it == "Today" || it == "Yesterday") it.lowercase() else it }

/**
 * Who an expense is with. It opens on up to four ready answers from your own past splits, each with its reason; nobody is picked until one is tapped.
 * One line finds anyone else, and a group that everyone picked is in is offered, never chosen for you.
 * [people] is off for an expense that is in a group already: it can only move to another group. [personal] says whether it may be Personal.
 */
@Composable fun WhoSheet(f: Form, s: Store, groups: List<Group>, people: Boolean, personal: Boolean, close: () -> Unit) {
    var typed by remember { mutableStateOf("") }; var picked by remember { mutableStateOf(f.others) }; var busy by remember { mutableStateOf("") }
    /** Everyone, A to Z: "people" or "groups". */
    var browse by remember { mutableStateOf(if (people) "" else "groups") }
    /** "See all 7": the groups these people share, as a list of its own. */
    var every by remember { mutableStateOf<List<String>>(emptyList()) }
    val context = LocalContext.current; val scope = rememberCoroutineScope(); val focus = LocalFocusManager.current; val me = s.myId; val expenses = s.data.expenses
    fun allowed() = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
    var refused by remember { mutableStateOf(false) }; var reading by remember { mutableStateOf(false) }
    fun load(quiet: Boolean) { reading = true; scope.launch { try { s.findContacts() } catch (e: ApiError) { if (!quiet) s.say(e) } catch (e: SecurityException) { refused = !quiet } finally { reading = false } } }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { if (it) load(false) else refused = true }
    // Contacts allowed before: have them ready for typing. It never asks for permission here.
    LaunchedEffect(Unit) { if (people && s.contacts == null && allowed()) load(true) }
    val calm = browse.isEmpty() && typed.isBlank() && every.isEmpty()

    Sheet(if (people) "Who’s in this?" else "Which group?", close, end = {
        if (people && calm) RoundButton(R.drawable.ic_format_list_bulleted, "Browse everyone") { Haptics.tick(); browse = "people" }
        else if (people) LinkButton("Back") { if (every.isNotEmpty()) every = emptyList() else { browse = ""; typed = "" } }
    }) { hide ->
        BackHandler(people && !calm) { if (every.isNotEmpty()) every = emptyList() else { browse = ""; typed = "" } }
        fun set(ids: List<String>) { picked = ids; typed = ""; every = emptyList() }
        fun toggle(id: String) { Haptics.tick(); set(if (id in picked) picked - id else picked + id) }
        fun use(g: Group) { Haptics.tick(); if (g.id != f.group) f.choose(s, g.id); f.same = false; hide() }
        fun solo() { Haptics.tick(); s.personal?.let { if (it.id != f.group) f.choose(s, it.id) } ?: f.personal(s); f.same = false; hide() }
        /** Nobody means Personal. */
        fun done(ids: List<String>) { if (ids.isEmpty()) return solo(); Haptics.tick(); if (f.group != null || ids != f.others) f.with(s, ids); f.same = false; hide() }
        fun meet(c: ContactPick) { if (busy.isNotEmpty()) return; busy = c.id; s.attempt({ busy = "" }) { val id = s.meet(c); busy = ""; if (id !in picked) set(picked + id) else typed = ""; Haptics.tick() } }

        val everyone = remember(s.people, s.data.groups, picked) { (s.people + s.data.groups.flatMap { g -> g.members.map { Friend(it.userId, it.displayName) } } + picked.map { Friend(it, s.name(it)) }).filter { it.userId != me }.distinctBy { it.userId } }
        val open = splitGroups(groups, me); val q = typed.trim(); val found = if (q.isEmpty()) Found() else findAnswers(q, everyone, groups, me)
        fun names(ids: List<String>) = andList(ids.map(s::first))

        fun row(g: Group, sub: String) = Choice("g${g.id}", g.name, sub, now = g.id == f.group, picture = { GroupTile(g.type, 40.dp) }) { use(g) }
        fun whole(g: Group) = "Everyone, ${count(g.members.size, "person", "people")}"
        fun adds(g: Group, who: List<String>): String { val more = g.adds(who, me)
            return if (more.isEmpty()) "Exactly these people" else "Adds ${if (more.size > 3) names(more.take(2)).replace(" and ", ", ") + " and ${more.size - 2} others" else names(more)} · ${count(g.members.size, "person", "people")}" }
        fun row(p: Friend, sub: String?) = Choice("p${p.userId}", p.displayName, sub, p.userId in picked, picture = { Avatar(p.userId, p.displayName, 40.dp) }) { toggle(p.userId) }
        fun within(id: String) = open.count { g -> g.members.any { it.userId == id } }.let { if (it == 0) null else "In ${count(it, "group", "groups")}" }
        /** The groups these people share: above the rest, and easy to pass by. */
        fun shared(who: List<String>, most: Int, skip: List<Group> = emptyList()): Part? {
            val list = sharedGroups(who, groups, expenses, me) - skip.toSet(); if (list.isEmpty()) return null
            return Part("Groups with ${names(who)}", list.take(most).map { row(it, adds(it, who)) }, if (list.size > most) "See all ${list.size}" to { every = who } else null)
        }
        fun new(name: String) = Choice("new", "Add “$name”", if (busy.isEmpty()) "Someone new, added by name" else "Adding…", picture = { Disc(R.drawable.ic_person_add, 40.dp) }) { meet(ContactPick(null, name, name, "")) }

        val parts: List<Part> = when {
            every.isNotEmpty() -> listOf(Part("Groups with ${names(every)}", sharedGroups(every, groups, expenses, me).map { row(it, adds(it, every)) }))
            browse.isNotEmpty() -> {
                val order = Collator.getInstance(); fun hit(n: String) = q.isEmpty() || n.contains(q, true)
                if (browse == "people") listOf(Part(null, everyone.filter { hit(it.displayName) }.sortedWith(compareBy(order) { it.displayName }).map { row(it, within(it.userId)) }))
                else listOf(Part(null, open.filter { hit(it.name) }.sortedWith(compareBy(order) { it.name }).map { row(it, whole(it)) } +
                    if (personal && !people && hit("Personal")) listOf(Choice("personal", "Personal", "Only you see it", now = f.group == s.personal?.id, picture = { Disc(R.drawable.ic_account_balance_wallet, 40.dp) }, act = ::solo)) else emptyList()))
            }
            q.isNotEmpty() -> {
                val known = everyone.map { it.userId }.toSet(); val called = everyone.map { it.displayName.lowercase() }.toSet(); val digits = q.filter(Char::isDigit)
                fun hit(c: ContactPick) = c.name.contains(q, true) || c.contact.contains(q, true) || digits.length > 2 && digits in c.number
                val on = s.contacts?.onSplitEco.orEmpty().filter { it.userId !in known && hit(it) }.take(5); val others = s.contacts?.others.orEmpty().filter { it.name.lowercase() !in called && hit(it) }.take(5)
                val several = found.people.size > 1 && found.of.size == found.people.size
                listOfNotNull(
                    Part(null, listOfNotNull(if (several) Choice("both", andList(found.people.map { s.first(it.userId) }), "No group", picture = { Faces(found.people.map { it.userId to it.displayName }, 30.dp) }) { done((picked + found.people.map { it.userId }).distinct()) } else null) +
                        found.people.map { row(it, if (found.of.isEmpty()) within(it.userId) else null) } + found.groups.map { row(it, whole(it)) } +
                        on.map { c -> Choice("c${c.id}", c.name, if (c.contact == c.name) "On SplitEco, in your contacts" else "On SplitEco, ${c.contact} in your contacts", false, picture = { Avatar(c.userId!!, c.name, 40.dp) }) { meet(c) } }),
                    if (found.of.isEmpty()) null else shared((picked + found.of).distinct(), 3, found.groups),
                    Part(null, others.map { c -> Choice("o${c.id}", c.name, if (busy == c.id) "Adding…" else "Your contacts · ${c.number}", picture = { Avatar(c.name, c.name, 40.dp) }) { meet(c) } } +
                        if ((everyone.map { it.displayName } + on.map { it.name }).none { it.equals(q, true) }) listOf(new(q)) else emptyList()),
                )
            }
            picked.isNotEmpty() -> {
                val offer = shared(picked, 2); val near = oftenWith(picked, groups, me, if (offer == null) 4 else 3)
                listOfNotNull(offer, Part(if (near.isEmpty()) "Type to add someone else" else "Add someone else?", near.mapNotNull { (id, n) -> everyone.firstOrNull { it.userId == id }?.let { row(it, "In ${count(n, "group", "groups")} with ${if (picked.size == 1) s.first(picked[0]) else "them"}") } }, "Start over" to { Haptics.tick(); set(emptyList()) }))
            }
            else -> listOf(Part("Suggested from your past splits", readyAnswers(expenses, groups, me, f.category) { id -> everyone.any { it.userId == id } }.mapNotNull { a ->
                val why = when (val w = a.why) { is Why.Last -> "last used ${day(w.at)}"; is Why.Before -> "last used ${day(w.at)}"; is Why.People -> "${w.description}, ${day(w.at)}"; is Why.Usual -> "you add ${w.category.label.lowercase()} here"; Why.Personal -> "Only you see it" }
                when (a) {
                    is Answer.In -> groups.first { it.id == a.group }.let { row(it, "${whole(it)} · $why") }
                    is Answer.With -> Choice("with", andList(a.people.map(s::first)), "No group · $why", picture = { Faces(a.people.map { it to s.name(it) }, if (a.people.size > 1) 28.dp else 40.dp) }) { done(a.people) }
                    Answer.Personal -> if (personal) Choice("personal", "Personal", why, now = f.others.isEmpty() && (f.group == null || f.group == s.personal?.id), picture = { Disc(R.drawable.ic_account_balance_wallet, 40.dp) }, act = ::solo) else null
                }
            }))
        }

        if (browse.isNotEmpty() && every.isEmpty() && people) Segments(listOf("people", "groups"), browse, { if (it == "people") "People" else "Groups" }, Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp)) { browse = it }
        CompositionLocalProvider(LocalCell provides P.raised) { LazyColumn(Modifier.fillMaxWidth().weight(1f, !calm), contentPadding = PaddingValues(bottom = 8.dp)) {
            parts.forEachIndexed { n, p ->
                if (p.title != null) item("title$n") { Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(start = 28.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Small(p.title, Modifier.weight(1f).semantics { heading() }); p.more?.let { (label, run) -> LinkButton(label) { run() } }
                } } else if (n > 0 && p.rows.isNotEmpty()) item("gap$n") { Spacer(Modifier.height(10.dp)) }
                cells(p.rows, { "$n ${it.key}" }) { i, c ->
                    Cell(i, p.rows.size, Modifier.animateItem().then(if (c.ticked != null) Modifier.semantics { selected = c.ticked } else Modifier), { c.act() }, if (c.ticked != null) Role.Checkbox else Role.Button) {
                        c.picture(); Two(c.title, c.sub); if (c.ticked != null) Tick(c.ticked) else if (c.now) Small("Now", weight = FontWeight.SemiBold)
                    }
                }
            }
            if (parts.all { it.rows.isEmpty() } && browse.isNotEmpty()) item("none") { Body(if (q.isNotEmpty()) "Nothing called “$q”" else if (browse == "people") "Nobody here yet" else "No groups yet", Modifier.fillMaxWidth().padding(28.dp, 40.dp), P.muted, lines = 2, align = TextAlign.Center) }
            if (q.isNotEmpty() && browse.isEmpty() && s.contacts == null) item("contacts") { Column(Modifier.padding(12.dp, 10.dp).fillMaxWidth().background(P.raised, RoundedCornerShape(20.dp)).padding(16.dp), Arrangement.spacedBy(8.dp)) {
                Body("Look in your contacts too", weight = FontWeight.Medium)
                Small(if (refused) "SplitEco can't see your contacts. Allow Contacts for SplitEco in Settings, or add people by name instead."
                    else "SplitEco reads the phone numbers in your contacts, scrambles them on your phone, and sends the scrambled numbers to our server to check who is already on SplitEco. Your contacts are not stored.", lines = 8)
                MainButton(if (refused && !allowed()) "Open Settings" else "Continue", quiet = true, busy = reading) {
                    if (allowed()) { refused = false; load(false) } else if (refused) context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))) else ask.launch(Manifest.permission.READ_CONTACTS)
                }
            } }
        } }

        // The one line for anyone else, with who is picked above it.
        HorizontalDivider(color = P.line)
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp), Arrangement.spacedBy(8.dp)) {
            val offered = if (browse.isNotEmpty() && every.isEmpty()) sharedGroups(picked, groups, expenses, me) else emptyList()
            offered.firstOrNull()?.let { g -> Row(verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp)).background(P.raised).clickable(role = Role.Button) { use(g) }.padding(horizontal = 12.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { GroupTile(g.type, 26.dp); Body("Use ${g.name}, all ${g.members.size}", Modifier.weight(1f), weight = FontWeight.Medium) }
                if (offered.size > 1) LinkButton("See all ${offered.size}") { every = picked }
            } }
            @OptIn(ExperimentalLayoutApi::class)
            if (people && picked.isNotEmpty()) FlowRow(Modifier.heightIn(max = 104.dp).verticalScroll(rememberScrollState()), Arrangement.spacedBy(6.dp)) { picked.forEach { id -> key(id) {
                Box(Modifier.heightIn(min = 48.dp).clip(CircleShape).clickable(role = Role.Button) { toggle(id) }.semantics(mergeDescendants = true) { contentDescription = "Remove ${s.full(id)}" }, Alignment.Center) {
                    Row(Modifier.heightIn(min = 36.dp).background(P.raised, CircleShape).padding(start = 5.dp, end = 10.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { Avatar(id, s.name(id), 26.dp); Small(s.first(id), Modifier.widthIn(max = 120.dp).clearAndSetSemantics { }, P.ink, FontWeight.Medium); Glyph(R.drawable.ic_close, size = 14.dp, tint = P.muted) }
                }
            } } }
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                Field(typed, { typed = it; every = emptyList() }, if (browse.isNotEmpty()) "Type to narrow it down" else if (picked.isNotEmpty()) "Anyone else?" else "Someone else? Type a name or group", Modifier.weight(1f), action = ImeAction.Done, caps = KeyboardCapitalization.Words,
                    end = if (typed.isEmpty()) null else ({ RoundButton(R.drawable.ic_close, "Clear", tint = P.muted) { typed = "" } })) {
                    // The keyboard's Done takes what is at the top.
                    val first = parts.firstOrNull { it.rows.isNotEmpty() }?.rows?.first()
                    if (q.isEmpty() || browse.isNotEmpty()) { if (picked.isNotEmpty()) done(picked) else focus.clearFocus() } else if (first?.ticked == true) typed = "" else first?.act?.invoke()
                }
                AnimatedVisibility(people && picked.isNotEmpty(), enter = scaleIn(Motion.menu(), 0.6f) + fadeIn(Motion.fade()), exit = scaleOut(Motion.fade(), 0.6f) + fadeOut(Motion.fade())) {
                    Box(Modifier.size(52.dp).clip(CircleShape).background(P.action).clickable(role = Role.Button) { done(picked) }.semantics { contentDescription = "Done" }, Alignment.Center) { Glyph(R.drawable.ic_check, tint = P.onAction) }
                }
            }
        }
    }
}
