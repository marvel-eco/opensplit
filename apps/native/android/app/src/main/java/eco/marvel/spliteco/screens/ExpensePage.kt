package eco.marvel.spliteco.screens

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable fun ExpensePage(id: String, from: String) {
    val s = LocalStore.current; val nav = LocalNav.current; val scope = rememberCoroutineScope()
    val known = s.expense(id); val l = rememberLoad(id) { known ?: s.api.get<ExpenseR>("/splits/expenses/$id").expense }; val e = known ?: l.value
    var comments by remember { mutableStateOf<List<Comment>?>(null) }; var draft by rememberSaveable { mutableStateOf("") }; var sending by remember { mutableStateOf(false) }; var busy by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf("") }; val shake = remember { Animatable(0f) }
    // Someone else's comment arrives with the same event that refreshes the lists.
    LaunchedEffect(id, s.data.savedAt) { runCatching { comments = s.api.get<CommentsR>("/splits/expenses/$id/comments").comments } }

    fun send() { val t = draft.trim(); if (t.isEmpty() || sending) return; sending = true; draft = ""; s.attempt({ draft = t; sending = false }) { val c = s.comment(id, t); comments = comments.orEmpty().filter { it.id != c.id } + c; sending = false } }
    /** Turns an open split into a real one, when it adds up. */
    fun finish(x: Expense) {
        val d = Division.of(x, s.group(x.groupId)?.members?.map { it.userId }.orEmpty())
        d.problem(x.amountCents, x.currency)?.let { Haptics.error(); scope.launch { shake.shiver() }; s.say(it); return }
        busy = true
        s.attempt({ busy = false }) {
            s.save(ExpenseBody(x.groupId, x.description, x.category, x.currency, x.amountCents, d.mode.method, x.paidByUserId, x.payers.takeIf { it.size > 1 }, d.inputs(x.amountCents), x.expenseDate.take(10), x.notes, x.eventId, x.receiptUrl), x.id)
            Haptics.success(); nav.back(); s.say("${x.description} is finished"); s.refreshSoon()
        }
    }
    fun move(x: Expense, g: Group) {
        s.attempt { s.move(x, g); Haptics.success(); s.say("Moved to ${g.name}") }
    }

    Box(Modifier.fillMaxSize().morph("expense/$id/$from", page = true)) {
        Page("", actions = { if (e != null) {
            RoundButton(R.drawable.ic_edit, "Edit") { nav.add("edit", id) }
            Box {
                RoundButton(R.drawable.ic_more_horiz, "More") { menu = "more" }
                Menu(menu.isNotEmpty(), { menu = "" }) {
                    if (menu == "move") s.homes(e).forEach { g -> MenuRow(g.name, picture = { GroupTile(g.type, 28.dp) }) { menu = ""; move(e, g) } }
                    else {
                        MenuRow("Add again", R.drawable.ic_repeat) { menu = ""; nav.add("again", id) }
                        if (s.homes(e).isNotEmpty()) MenuRow(if (e.groupId == s.personal?.id) "Move to a group" else "Move to Personal", R.drawable.ic_folder) { if (e.groupId == s.personal?.id) menu = "move" else { menu = ""; move(e, s.personal!!) } }
                        MenuRow("Delete", R.drawable.ic_delete, danger = true) { menu = ""; nav.back(); s.scope.launch { delay(380); Haptics.delete(); s.delete(e) } }
                    }
                }
            }
        } }, footer = if (e == null) null else ({
            Field(draft, { draft = it }, "Add a comment", bg = P.card, action = ImeAction.Send, caps = KeyboardCapitalization.Sentences, done = ::send, end = {
                val on = draft.isNotBlank(); IconButton(::send, Modifier.size(48.dp), on && !sending) { Box(Modifier.size(36.dp).background(if (on) P.action else androidx.compose.ui.graphics.Color.Transparent, CircleShape), Alignment.Center) { Glyph(R.drawable.ic_arrow_upward, "Send", size = 20.dp, tint = if (on) P.onAction else P.muted) } }
            })
        })) {
            if (e == null) { if (l.failed) item { EmptyNote("This expense isn't here any more", "Someone may have deleted it.") } else item { Skeleton(3) } } else {
                item("head") { Row(Modifier.fillMaxWidth().padding(16.dp, 4.dp).padding(bottom = 14.dp).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(16.dp)) {
                    CategoryDisc(e.category, 60.dp)
                    Column(Modifier.weight(1f)) {
                        Text(e.description, color = P.ink, fontSize = 19.sp, lineHeight = 24.sp)
                        Rolling(e.amountCents.moneyExact(e.currency), e.amountCents, MaterialTheme.typography.displayMedium.copy(fontSize = 36.sp, lineHeight = 42.sp), P.ink)
                        Small(listOfNotNull(e.category.label, Day.date(e.expenseDate).format(DateTimeFormatter.ofPattern("d MMMM")), s.group(e.groupId)?.name).joinToString(" · ") + if (e.recurringRuleId != null) " · repeats" else "", lines = 2)
                    }
                } }
                if (e.isOpen) item("open") { Column(Modifier.padding(16.dp, 0.dp, 16.dp, 14.dp).fillMaxWidth().background(P.card, RoundedCornerShape(22.dp)).padding(16.dp), Arrangement.spacedBy(4.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) { LiveDot(); Body("Started by ${if (e.createdBy == s.myId) "you" else s.first(e.createdBy)}", weight = FontWeight.Medium) }
                    Small("Open splits don't count in balances until someone finishes them.", lines = 3)
                    MainButton("Finish split", Modifier.padding(top = 10.dp).graphicsLayer { translationX = shake.value * density }, busy = busy) { finish(e) }
                } }
                part("people") { People(e, s) }
                e.draftState?.billItems?.takeIf { it.isNotEmpty() }?.let { items -> part("items") { Label("Items"); items.forEach { Row(Modifier.fillMaxWidth().heightIn(min = 32.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) { Body(it.name, Modifier.weight(1f), lines = 2); Body((it.total ?: 0).moneyExact(e.currency)) } } } }
                e.notes?.takeIf { it.isNotBlank() }?.let { part("notes") { Label("Notes"); Body(it, lines = 40) } }
                part("comments") { Label("Comments"); comments?.let { all -> if (all.isEmpty()) Small("No comments yet."); all.forEach { c -> Row(Modifier.fillMaxWidth().padding(vertical = 7.dp).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(12.dp)) {
                    Avatar(c.authorUserId, c.authorName, 34.dp); Column { Small("${if (c.authorUserId == s.myId) "You" else c.authorName} · ${Day.label(Day.date(c.createdAt))}"); Body(c.body, lines = 40) } } } } }
            }
        }
        Toasts(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().imePadding().padding(bottom = 84.dp))
    }
}
private fun LazyListScope.part(key: String, content: @Composable ColumnScope.() -> Unit) = item(key) { HorizontalDivider(Modifier.padding(horizontal = 16.dp), color = P.line); Column(Modifier.fillMaxWidth().padding(16.dp, 14.dp), content = content) }
@Composable private fun Label(t: String) = Small(t, Modifier.padding(bottom = 4.dp).semantics { heading() }, weight = FontWeight.Medium)

@Composable private fun People(e: Expense, s: Store) = (e.payers.map { it.userId } + e.shares.map { it.userId }).distinct().forEach { p ->
    val paid = e.payers.firstOrNull { it.userId == p }?.paidCents ?: 0; val owes = e.shares.firstOrNull { it.userId == p }?.owedCents ?: 0; val you = p == s.myId; val owe = if (you) "owe" else "owes"
    Row(Modifier.padding(start = if (paid > 0) 0.dp else 22.dp).heightIn(min = if (paid > 0) 54.dp else 46.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
        Avatar(p, s.name(p), if (paid > 0) 42.dp else 34.dp); val b = owes.moneyExact(e.currency)
        val t = if (paid > 0) "${s.first(p)} paid ${paid.moneyExact(e.currency)}" + (if (owes > 0) " and $owe $b" else "") else if (owes == 0L && e.isOpen) "${s.first(p)} ${if (you) "haven't" else "hasn't"} claimed yet" else "${s.first(p)} $owe $b"
        if (paid > 0) Body(t, lines = 2) else Small(t, lines = 2)
    }
}
