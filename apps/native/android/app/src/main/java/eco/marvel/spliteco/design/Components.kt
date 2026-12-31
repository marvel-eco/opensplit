package eco.marvel.spliteco.design

import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.interaction.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.selection.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import java.time.format.DateTimeFormatter
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

val LocalStore = compositionLocalOf<Store> { error("no store") }

// Shared bounds: a row opens into the page it stands for, and closes back into it.
@OptIn(ExperimentalSharedTransitionApi::class) val LocalShared = compositionLocalOf<SharedTransitionScope?> { null }
val LocalVisible = compositionLocalOf<AnimatedVisibilityScope?> { null }

@OptIn(ExperimentalSharedTransitionApi::class)
/** The row or button and the page it grows into share these bounds. The page lies on top and stays solid until it has nearly reached the row again. */
@Composable fun Modifier.morph(key: String, corner: Dp = 28.dp, page: Boolean = false): Modifier {
    val shared = LocalShared.current ?: return this
    val visible = LocalVisible.current ?: return this
    return with(shared) {
        this@morph.sharedBounds(rememberSharedContentState(key), visible, enter = fadeIn(tween(if (page) 90 else 0)), exit = if (page) fadeOut(tween(110, 170)) else fadeOut(tween(200)),
            zIndexInOverlay = if (page) 0.5f else 0f, boundsTransform = { _, _ -> Motion.zoom() }, resizeMode = SharedTransitionScope.ResizeMode.scaleToBounds(ContentScale.FillWidth, Alignment.TopCenter),
            clipInOverlayDuringTransition = OverlayClip(RoundedCornerShape(corner)))
    }
}

// Text

private val type @Composable @ReadOnlyComposable get() = MaterialTheme.typography
/** At the largest text sizes a line that would be cut short gets a second one. */
@Composable private fun room(lines: Int) = if (LocalDensity.current.fontScale > 1.4f) lines * 2 else lines
@Composable fun Body(text: String, modifier: Modifier = Modifier, color: Color = P.ink, weight: FontWeight? = null, lines: Int = 1, align: TextAlign? = null) =
    Text(text, modifier, color, fontWeight = weight, maxLines = room(lines), overflow = TextOverflow.Ellipsis, textAlign = align, style = type.bodyLarge.merge(Digits))
@Composable fun Small(text: String, modifier: Modifier = Modifier, color: Color = P.muted, weight: FontWeight? = null, lines: Int = 1, align: TextAlign? = null) =
    Text(text, modifier, color, fontWeight = weight, maxLines = room(lines), overflow = TextOverflow.Ellipsis, textAlign = align, style = type.bodyMedium.merge(Digits))
@Composable fun Heading(text: String, modifier: Modifier = Modifier) = Text(text, modifier.padding(start = 28.dp, end = 16.dp, top = 18.dp, bottom = 8.dp).semantics { heading() }, P.muted, style = type.labelLarge)

/** Digits roll to their new value, up for more and down for less. */
@Composable fun Rolling(text: String, value: Long, style: TextStyle, color: Color, modifier: Modifier = Modifier, typed: Boolean = false) {
    val up = remember { longArrayOf(value) }; val rising = value >= up[0]
    SideEffect { up[0] = value }
    // Long amounts shrink to fit rather than lose a digit.
    BoxWithConstraints(modifier) {
        val measure = androidx.compose.ui.text.rememberTextMeasurer(); val full = LocalTextStyle.current.merge(style).merge(Digits)
        // Measured a character at a time, as they are drawn: together they are wider than the line.
        val wide = remember(text, full) { text.groupingBy { it }.eachCount().entries.sumOf { (c, n) -> n * measure.measure("$c", full, maxLines = 1, softWrap = false).size.width } }
        val fit = if (wide > constraints.maxWidth && constraints.hasBoundedWidth) full.copy(fontSize = full.fontSize * (constraints.maxWidth.toFloat() / wide * 0.98f), lineHeight = TextUnit.Unspecified) else full
        Row(Modifier.clearAndSetSemantics { contentDescription = text }) {
            // Counted from the right, so the paise stay the paise when a digit is added in front.
            // While you type it is the other way round: what you typed stays, and only the new digit arrives.
            var n = 0
            text.forEachIndexed { i, ch -> key(if (!typed) text.length - i else if (ch == ',') "c$n" else "d${n++}") {
                AnimatedContent(ch, label = "digit", transitionSpec = {
                    (slideInVertically(Motion.page()) { if (rising) it / 2 else -it / 2 } + fadeIn(Motion.fade())) togetherWith
                        (slideOutVertically(Motion.page()) { if (rising) -it / 2 else it / 2 } + fadeOut(Motion.fade())) using SizeTransform(false)
                }) { Text("$it", style = fit, color = color, maxLines = 1, softWrap = false) }
            } }
        }
    }
}

// Pictures

@Composable fun Glyph(icon: Int, label: String? = null, modifier: Modifier = Modifier, size: Dp = 24.dp, tint: Color = LocalContentColor.current) =
    Icon(painterResource(icon), label, modifier.size(size), tint)
@Composable fun Dp.fixedSp() = with(LocalDensity.current) { toSp() }
@Composable fun Avatar(id: String, name: String, size: Dp = 42.dp, modifier: Modifier = Modifier) {
    val (bg, fg) = Tint.colors(id); val letters = Tint.initials(name)
    // Letters in a picture don't grow with the text size.
    val font = (size * 0.36f).fixedSp()
    Box(modifier.size(size).background(bg, CircleShape).clearAndSetSemantics { }, Alignment.Center) {
        if (letters.isEmpty()) Glyph(R.drawable.ic_person, size = size * 0.55f, tint = fg) else Text(letters, color = fg, fontSize = font, lineHeight = font, fontWeight = FontWeight.SemiBold)
    }
}
@Composable fun GroupTile(type: GroupType, size: Dp = 48.dp) = Box(Modifier.size(size).background(Brush.linearGradient(type.gradient), RoundedCornerShape(size * 0.3f)), Alignment.Center) { Glyph(type.icon, size = size * 0.48f, tint = Color.White) }
@Composable fun CategoryDisc(category: Category, size: Dp = 42.dp) = Box(Modifier.size(size).background(category.color(), CircleShape), Alignment.Center) { Glyph(category.icon, size = size * 0.52f, tint = OnColor) }
@Composable fun Disc(icon: Int, size: Dp = 42.dp) = Box(Modifier.size(size).background(P.raised, CircleShape), Alignment.Center) { Glyph(icon, size = size * 0.5f, tint = P.ink) }
@Composable fun LiveDot() {
    val a = if (Motion.still) 1f else rememberInfiniteTransition(label = "live").animateFloat(1f, 0.35f, infiniteRepeatable(tween(1800), RepeatMode.Reverse), label = "live").value
    Box(Modifier.size(8.dp).graphicsLayer { alpha = a }.background(P.owed, CircleShape))
}

// Things you press

@Composable fun RoundButton(icon: Int, label: String, modifier: Modifier = Modifier, enabled: Boolean = true, badge: Boolean = false, tint: Color = P.ink, onClick: () -> Unit) {
    IconButton(onClick, modifier.size(48.dp), enabled) {
        Box { Glyph(icon, label, tint = if (enabled) tint else P.muted.copy(alpha = 0.5f)); if (badge) Box(Modifier.align(Alignment.TopEnd).size(9.dp).background(P.owe, CircleShape)) }
    }
}
/** The big button: round, and squarer while it is pressed. */
@Composable fun MainButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, quiet: Boolean = false, busy: Boolean = false, icon: Int? = null, onClick: () -> Unit) {
    val touch = remember { MutableInteractionSource() }; val down by touch.collectIsPressedAsState()
    val corner by animateDpAsState(if (down) 16.dp else 28.dp, Motion.snap(), label = "corner")
    Button(onClick, modifier.fillMaxWidth().heightIn(min = 56.dp), enabled && !busy, RoundedCornerShape(corner), interactionSource = touch,
        colors = ButtonDefaults.buttonColors(if (quiet) P.raised else P.action, if (quiet) P.ink else P.onAction, P.raised, P.muted)) {
        if (busy) CircularProgressIndicator(Modifier.size(22.dp), P.muted, 2.5.dp)
        else { icon?.let { Glyph(it, size = 20.dp); Spacer(Modifier.width(8.dp)) }; Text(text, style = type.titleMedium, textAlign = TextAlign.Center) }
    }
}
@Composable fun LinkButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, color: Color = P.ink, onClick: () -> Unit) =
    TextButton(onClick, modifier.heightIn(min = 48.dp), enabled, colors = ButtonDefaults.textButtonColors(contentColor = color, disabledContentColor = P.muted)) { Text(text, style = type.titleMedium) }
/** One of a filter's choices, or something to do. */
@Composable fun Chip(text: String, on: Boolean = false, icon: Int? = null, live: Boolean = false, chosen: Boolean? = null, onClick: () -> Unit) {
    val bg by animateColorAsState(if (on) P.action else Color.Transparent, Motion.fade(), label = "chip")
    Box(Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(10.dp)).clickable(role = if (chosen != null) Role.RadioButton else Role.Button, onClick = onClick).semantics { if (chosen != null) selected = chosen }, Alignment.Center) {
        Row(Modifier.heightIn(min = 36.dp).background(bg, RoundedCornerShape(10.dp)).border(1.dp, if (on) Color.Transparent else P.strong, RoundedCornerShape(10.dp)).padding(horizontal = 14.dp),
            Arrangement.spacedBy(7.dp), Alignment.CenterVertically) {
            val fg = if (on) P.onAction else P.ink
            if (live) LiveDot(); icon?.let { Glyph(it, size = 18.dp, tint = fg) }
            Text(text, Modifier.widthIn(max = 190.dp), color = fg, style = type.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
@Composable fun ChipRow(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) = Row(modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 6.dp), Arrangement.spacedBy(8.dp), content = content)

/** Separate buttons that share a row; the chosen one is solid and turns round. */
@Composable fun <T> Segments(all: List<T>, chosen: T, label: (T) -> String, modifier: Modifier = Modifier, pick: (T) -> Unit) {
    Row(modifier.fillMaxWidth().selectableGroup(), Arrangement.spacedBy(3.dp)) { all.forEachIndexed { i, v ->
        val on = v == chosen
        val l by animateDpAsState(if (on || i == 0) 20.dp else 9.dp, Motion.snap(), label = "l"); val r by animateDpAsState(if (on || i == all.lastIndex) 20.dp else 9.dp, Motion.snap(), label = "r")
        val bg by animateColorAsState(if (on) P.action else P.raised, Motion.fade(), label = "bg")
        val shape = RoundedCornerShape(l.coerceAtLeast(0.dp), r.coerceAtLeast(0.dp), r.coerceAtLeast(0.dp), l.coerceAtLeast(0.dp))
        Box(Modifier.weight(1f).heightIn(min = 48.dp).selectable(on, remember { MutableInteractionSource() }, null, role = Role.RadioButton) { if (!on) { Haptics.tick(); pick(v) } }, Alignment.Center) {
            Box(Modifier.fillMaxWidth().heightIn(min = 40.dp).background(bg, shape), Alignment.Center) { Text(label(v), color = if (on) P.onAction else P.ink, style = type.labelLarge, maxLines = 1) }
        }
    } }
}
@Composable fun Toggle(on: Boolean, enabled: Boolean = true, modifier: Modifier = Modifier, change: ((Boolean) -> Unit)?) = Switch(on, change?.let { f -> { v -> Haptics.toggle(v); f(v) } }, modifier, enabled = enabled,
    colors = SwitchDefaults.colors(P.onAction, P.action, uncheckedThumbColor = P.muted, uncheckedTrackColor = P.raised, uncheckedBorderColor = P.strong))

@Composable fun Field(value: String, change: (String) -> Unit, hint: String, modifier: Modifier = Modifier, type: KeyboardType = KeyboardType.Text, action: ImeAction = ImeAction.Done, lines: Int = 1,
    align: TextAlign = TextAlign.Start, style: TextStyle = MaterialTheme.typography.bodyLarge, bg: Color = P.raised, caps: KeyboardCapitalization = KeyboardCapitalization.Unspecified, end: (@Composable () -> Unit)? = null, done: (() -> Unit)? = null) {
    val touch = remember { MutableInteractionSource() }; val on by touch.collectIsFocusedAsState(); val focus = LocalFocusManager.current
    BasicTextField(value, change, modifier.fillMaxWidth().semantics { contentDescription = hint }, singleLine = lines == 1, minLines = lines, maxLines = if (lines == 1) 1 else 8, interactionSource = touch, cursorBrush = SolidColor(P.ink),
        textStyle = style.merge(Digits).copy(color = P.ink, textAlign = align), keyboardOptions = KeyboardOptions(caps, keyboardType = type, imeAction = if (lines == 1) action else ImeAction.Default, autoCorrectEnabled = type == KeyboardType.Text),
        keyboardActions = KeyboardActions { if (done != null) done() else focus.clearFocus() },
    ) { inner ->
        Row(Modifier.heightIn(min = 52.dp).background(bg, RoundedCornerShape(14.dp)).border(2.dp, if (on) P.ink else Color.Transparent, RoundedCornerShape(14.dp)).padding(start = 16.dp, end = if (end == null) 16.dp else 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.weight(1f).padding(vertical = 14.dp), if (align == TextAlign.Center) Alignment.Center else Alignment.CenterStart) {
                if (value.isEmpty()) Text(hint, Modifier.clearAndSetSemantics { }, P.muted, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis); inner()
            }
            end?.invoke()
        }
    }
}

// Asking

@Composable fun Menu(open: Boolean, close: () -> Unit, offset: DpOffset = DpOffset(0.dp, 4.dp), content: @Composable ColumnScope.() -> Unit) =
    DropdownMenu(open, close, Modifier.widthIn(min = 214.dp).padding(horizontal = 6.dp), offset, shape = RoundedCornerShape(18.dp), containerColor = if (P.dark) P.raised else P.card, content = content)
@Composable fun MenuRow(text: String, icon: Int? = null, chosen: Boolean = false, danger: Boolean = false, picture: (@Composable () -> Unit)? = null, onClick: () -> Unit) {
    val fg = if (danger) P.owe else P.ink
    DropdownMenuItem({ Text(text, color = fg, style = type.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis) }, onClick, Modifier.clip(RoundedCornerShape(12.dp)).semantics { if (chosen) selected = true },
        leadingIcon = picture ?: icon?.let { { Glyph(it, tint = fg, size = 22.dp) } }, trailingIcon = if (chosen) ({ Glyph(R.drawable.ic_check, tint = fg, size = 20.dp) }) else null, contentPadding = PaddingValues(horizontal = 12.dp))
}
/** A small question with room for one answer. [yes] returns what is wrong with it, or null to close. */
@Composable fun Ask(title: String, close: () -> Unit, yes: String, text: String? = null, start: String? = null, hint: String = "", type: KeyboardType = KeyboardType.Text, danger: Boolean = false, set: (String) -> String?) {
    var typed by remember { mutableStateOf(start ?: "") }; var wrong by remember { mutableStateOf<String?>(null) }
    val focus = remember { androidx.compose.ui.focus.FocusRequester() }
    fun go() { val w = set(typed); if (w == null) close() else { Haptics.error(); wrong = w } }
    if (start != null) LaunchedEffect(Unit) { delay(80); runCatching { focus.requestFocus() } }
    AlertDialog(close, { LinkButton(yes, color = if (danger) P.owe else P.ink) { go() } }, dismissButton = { LinkButton("Cancel") { close() } }, title = { Text(title) }, containerColor = P.sheet, titleContentColor = P.ink, textContentColor = P.muted,
        text = if (text == null && start == null) null else ({ Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            text?.let { Text(it, style = MaterialTheme.typography.bodyLarge) }
            if (start != null) Field(typed, { typed = it; wrong = null }, hint, Modifier.focusRequester(focus), type, done = ::go)
            wrong?.let { Small(it, color = P.owe, lines = 3) }
        } }))
}

/** Short messages, at the bottom; also shown inside sheets, which float above the page. */
@Composable fun Toasts(modifier: Modifier = Modifier) {
    val s = LocalStore.current; val t = s.toast
    LaunchedEffect(t) { if (t != null) { delay(if (t.undo != null || t.failed) 5000 else 2600); if (s.toast === t) s.toast = null } }
    AnimatedContent(t, modifier.fillMaxWidth().padding(horizontal = 12.dp), label = "toast", contentAlignment = Alignment.BottomCenter, transitionSpec = {
        (slideInVertically(Motion.menu()) { it / 2 } + fadeIn(Motion.fade())) togetherWith fadeOut(Motion.fade())
    }) { n ->
        if (n == null) Box(Modifier.fillMaxWidth())
        else Surface(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, RoundedCornerShape(14.dp), Color(0xFF2E2F33), Color(0xFFEDEDED), shadowElevation = 6.dp) {
            Row(Modifier.heightIn(min = 52.dp).padding(start = 16.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(n.text, Modifier.weight(1f).padding(vertical = 14.dp), style = type.bodyMedium)
                n.undo?.let { u -> TextButton({ s.toast = null; u() }, colors = ButtonDefaults.textButtonColors(contentColor = Color(0xFFEDEDED))) { Text("Undo", fontWeight = FontWeight.SemiBold) } }
            }
        }
    }
}

// Lists

/** Rows sit in rounded groups: 20 outside, 5 between, 2 dp apart. */
fun cellShape(i: Int, n: Int): RoundedCornerShape { val t = if (i == 0) 20.dp else 5.dp; val b = if (i == n - 1) 20.dp else 5.dp; return RoundedCornerShape(t, t, b, b) }
val LocalCell = compositionLocalOf<Color?> { null }
@Composable fun Cell(i: Int = 0, n: Int = 1, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, role: Role? = null, content: @Composable RowScope.() -> Unit) {
    Row(modifier.padding(start = 12.dp, end = 12.dp, bottom = 2.dp).fillMaxWidth().clip(cellShape(i, n)).background(LocalCell.current ?: P.card).then(if (onClick != null) Modifier.clickable(role = role, onClick = onClick) else Modifier)
        .heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 10.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically, content)
}
inline fun <T> LazyListScope.cells(items: List<T>, crossinline key: (T) -> Any, crossinline content: @Composable LazyItemScope.(Int, T) -> Unit) = itemsIndexed(items, { _, v -> key(v) }) { i, v -> content(i, v) }
@Composable fun RowScope.Two(a: String, b: String?, weight: FontWeight? = null, lines: Int = 1) = Column(Modifier.weight(1f)) { Body(a, weight = weight, lines = lines); if (b != null) Small(b, lines = lines) }

@Composable fun RowMoney(cents: Long, currency: String, label: String?, color: Color = P.money(cents)) = Column(horizontalAlignment = Alignment.End) {
    if (label != null) Text(label, color = color, style = type.bodySmall, maxLines = 1)
    Text(cents.moneyShort(currency), color = color, style = type.bodyLarge.merge(Digits), fontWeight = FontWeight.SemiBold, maxLines = 1)
}
/** What stands between you and someone, or a group. */
@Composable fun Owing(m: Money?) { if (m != null && m.amountCents != 0L) RowMoney(m.amountCents, m.currency, if (m.amountCents > 0) "owes you" else "you owe") else Small("settled up") }

@Composable fun DateColumn(d: java.time.LocalDate) = Column(Modifier.widthIn(min = 28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
    Text(d.format(DateTimeFormatter.ofPattern("MMM")), color = P.muted, style = type.labelMedium, maxLines = 1); Text("${d.dayOfMonth}", color = P.muted, style = type.bodyLarge.merge(Digits), fontWeight = FontWeight.Medium)
}
/** [other]: on someone's page, the amount is what the expense means between the two of you, and the line says where it was. */
/** Round a row's picture while it is saved, and a tick over it once it is. */
@Composable private fun Saving(category: Category, ring: Boolean, tick: Boolean) = Box(Modifier.size(42.dp), Alignment.Center) {
    CategoryDisc(category)
    if (ring) { if (Motion.still) Box(Modifier.size(42.dp).border(2.5.dp, P.ink, CircleShape)) else CircularProgressIndicator(Modifier.size(42.dp), P.ink, 2.5.dp, Color.Transparent) }
    AnimatedVisibility(tick, enter = if (Motion.still) fadeIn(Motion.fade()) else scaleIn(Motion.menu(), 0.4f) + fadeIn(Motion.fade()), exit = fadeOut(Motion.fade())) {
        Box(Modifier.size(42.dp).background(P.owed, CircleShape), Alignment.Center) { Glyph(R.drawable.ic_check, size = 24.dp, tint = P.page) }
    }
}
/** [sent] is how far saving it has come; [ticked] is for a moment after. */
@Composable fun RowScope.ExpenseLine(e: Expense, other: String? = null, sent: Sending? = null, ticked: Boolean = false) {
    val going = sent != null && sent.state == SendState.Saving && sent.saved == null
    // The ring comes only if the answer isn't there when the window lands, and then stays long enough to be seen.
    var ring by remember(e.id) { mutableStateOf(false) }; var tick by remember(e.id) { mutableStateOf(false) }; var since by remember(e.id) { mutableLongStateOf(0) }
    LaunchedEffect(going, ticked) {
        if (going) { delay(350); since = System.currentTimeMillis(); ring = true }
        else { if (ring) delay((600 - (System.currentTimeMillis() - since)).coerceAtLeast(0)); ring = false; if (ticked) { tick = true; delay(1_500) }; tick = false }
    }
    val s = LocalStore.current; val net = e.net(s.myId); val mine = e.groupId != null && e.groupId == s.personal?.id
    val involved = e.shares.any { it.userId == s.myId } || e.payers.any { it.userId == s.myId }; val amount = e.amountCents.moneyShort(e.currency)
    DateColumn(Day.date(e.expenseDate)); Saving(e.category, ring, tick)
    val status = if (ring || going) "Saving…" else if (tick) "Saved" else if (sent != null && sent.state != SendState.Saving) (if (sent.saved != null) "Photo or repeat not saved yet" else if (sent.change) "Change not saved" else "Not saved yet") + " · ${sent.why}" else null
    if (status != null) Column(Modifier.weight(1f)) { Body(e.description); Small(status, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, if (sent != null && sent.state != SendState.Saving) P.owe else P.muted, lines = 2) }
    else Two(e.description, (if (mine) amount else "${s.first(e.paidByUserId)} paid $amount") + (if (other == null) "" else " · ${s.group(e.groupId)?.name ?: "No group"}") + if (e.isOpen) " · unfinished" else "")
    when {
        e.isOpen -> Row(Modifier.heightIn(min = 28.dp).background(P.raised, CircleShape).padding(horizontal = 10.dp), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) { LiveDot(); Text("Open", color = P.ink, style = type.labelMedium) }
        mine -> {}
        other != null -> e.between(s.myId, other).let { if (it == 0L) Small("even") else RowMoney(it, e.currency, if (it > 0) "owes you" else "you owe") }
        !involved -> Small("not in it")
        net == 0L -> Small("settled up")
        else -> RowMoney(net, e.currency, if (net > 0) "you get" else "your share")
    }
}

/**
 * Swipe right to do it again, left to uncover Delete. The row resists, says so
 * once with a tap you can feel, and does nothing until you let go.
 */
@Composable fun SwipeRow(shape: RoundedCornerShape, again: (() -> Unit)?, delete: () -> Unit, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val x = remember { Animatable(0f) }; val scope = rememberCoroutineScope(); val d = LocalDensity.current
    val far = with(d) { 78.dp.toPx() }; val rest = with(d) { -92.dp.toPx() }
    var armed by remember { mutableStateOf(false) }
    val grow by animateFloatAsState(if (armed) 1f else 0.55f, Motion.snap(), label = "grow")
    Box(modifier.padding(start = 12.dp, end = 12.dp, bottom = 2.dp).fillMaxWidth().clip(shape)
        .semantics { customActions = listOfNotNull(again?.let { CustomAccessibilityAction("Add again") { it(); true } }, CustomAccessibilityAction("Delete") { delete(); true }) }
        .draggable(rememberDraggableState { by ->
            val to = x.value + if (x.value > far || x.value < rest) by * 0.4f else by
            // At once: a late one would cancel the spring that follows the finger.
            scope.launch(start = CoroutineStart.UNDISPATCHED) { x.snapTo(if (again == null) to.coerceAtMost(0f) else to) }
            val past = again != null && to > far
            if (past && !armed) Haptics.ready()
            armed = past
        }, Orientation.Horizontal, onDragStopped = { v ->
            if (armed) { armed = false; again?.invoke(); x.animateTo(0f, Motion.page()) } else x.animateTo(if (x.value < rest / 2 || x.value < 0 && v < -1200) rest else 0f, Motion.page(), v)
        })) {
        if (x.value > 0) Box(Modifier.matchParentSize().background(P.raised)) {
            Row(Modifier.fillMaxHeight().fillMaxWidth(grow).background(P.action).padding(horizontal = 20.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) { Glyph(R.drawable.ic_repeat, size = 20.dp, tint = P.onAction); Text("Add again", color = P.onAction, style = type.labelLarge, maxLines = 1) }
        }
        if (x.value < 0) Box(Modifier.matchParentSize().background(P.owe)) {
            Column(Modifier.align(Alignment.CenterEnd).fillMaxHeight().width(92.dp).clickable(role = Role.Button) { delete() }, Arrangement.Center, Alignment.CenterHorizontally) { Glyph(R.drawable.ic_delete, size = 22.dp, tint = P.page); Text("Delete", color = P.page, style = type.labelMedium) }
        }
        Box(Modifier.offset { IntOffset(x.value.roundToInt(), 0) }.background(LocalCell.current ?: P.card)) {
            content()
            // An open row closes first; the next tap opens the expense.
            if (abs(x.targetValue) > 1f && !x.isRunning) Box(Modifier.matchParentSize().clickable(null, null) { scope.launch { x.animateTo(0f, Motion.page()) } })
        }
    }
}

@Composable fun EmptyNote(title: String, note: String, action: String? = null, run: () -> Unit = {}) = Column(Modifier.fillMaxWidth().padding(horizontal = 36.dp, vertical = 56.dp), Arrangement.spacedBy(8.dp), Alignment.CenterHorizontally) {
    BrandCoin(64.dp, Modifier.padding(bottom = 8.dp)) { 0f }
    Text(title, color = P.ink, style = type.titleLarge, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
    Text(note, Modifier.widthIn(max = 300.dp), P.muted, style = type.bodyLarge, textAlign = TextAlign.Center)
    if (action != null) MainButton(action, Modifier.padding(top = 14.dp).widthIn(max = 240.dp), onClick = run)
}
/** Rows' shapes while the first load is on its way. */
@Composable fun Skeleton(rows: Int = 6) {
    val a = if (Motion.still) 1f else rememberInfiniteTransition(label = "sk").animateFloat(1f, 0.45f, infiniteRepeatable(tween(1300), RepeatMode.Reverse), label = "sk").value
    Column(Modifier.graphicsLayer { alpha = a }.clearAndSetSemantics { contentDescription = "Loading" }) { repeat(rows) { i -> Cell(i, rows) {
        Box(Modifier.size(42.dp).background(P.raised, CircleShape))
        Column(Modifier.weight(1f), Arrangement.spacedBy(8.dp)) { Box(Modifier.fillMaxWidth(0.55f).height(14.dp).background(P.raised, CircleShape)); Box(Modifier.fillMaxWidth(0.35f).height(12.dp).background(P.raised, CircleShape)) }
    } } }
}
/** A page that keeps its own data: what it shows before, after and without it. */
@Composable fun <T> rememberLoad(vararg keys: Any?, load: suspend () -> T): Load<T> {
    val l = remember { Load<T>() }
    LaunchedEffect(l.tries, *keys) { try { l.value = load(); l.failed = false } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { l.failed = l.value == null } }
    return l
}
class Load<T> { var value by mutableStateOf<T?>(null); var failed by mutableStateOf(false); var tries by mutableIntStateOf(0); fun again() { failed = false; tries++ } }
fun <T> LazyListScope.loaded(l: Load<T>, content: LazyListScope.(T) -> Unit) {
    val v = l.value
    if (v != null) content(v) else if (l.failed) item { EmptyNote("Couldn't load this", "Check your connection, then try again.", "Try again") { l.again() } } else item { Skeleton(4) }
}
