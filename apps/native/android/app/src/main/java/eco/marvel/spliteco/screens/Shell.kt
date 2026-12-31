package eco.marvel.spliteco.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import androidx.navigation.*
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.*
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private class Tab(val route: String, val label: String, val icon: Int, val outline: Int)
private val tabs = listOf(
    Tab("home", "Home", R.drawable.ic_home, R.drawable.ic_home_outline), Tab("groups", "Groups", R.drawable.ic_group, R.drawable.ic_group_outline),
    Tab("personal", "Personal", R.drawable.ic_account_balance_wallet, R.drawable.ic_account_balance_wallet_outline), Tab("activity", "Activity", R.drawable.ic_schedule, R.drawable.ic_schedule_outline),
    Tab("account", "Account", R.drawable.ic_account_circle, R.drawable.ic_account_circle_outline),
)
/** Pages that cover everything, bar included, and grow out of what opened them. */
private val over = setOf("expense", "add", "scan")
/** Forms with their own button at the bottom, where the bar would be. */
private val forms = setOf("newgroup", "join", "import")
/** Pages where adding an expense makes sense, with every tab's first page but Account's. */
private val adding = setOf("group", "person", "event", "all")
/** The page has the Add button, so its list ends above it. */
private val LocalAdds = compositionLocalOf { true }

data class Settling(val group: String?, val from: String, val to: String, val currency: String, val cents: Long)
class Asked(val group: String?, val person: String?)

/** Where you are, and how to get elsewhere. Each tab keeps its own pages, and each page its own tab's prefix. */
class Nav(val c: NavHostController) {
    /** The pages where the Add button has shrunk to its plus. It stays a plus there for as long as the page is open. */
    private val shrunk = mutableStateMapOf<String, Unit>()
    fun mini(e: NavBackStackEntry?) = e != null && e.id in shrunk
    fun shrink() { c.currentBackStackEntry?.let { if (it.id !in shrunk) shrunk[it.id] = Unit } }
    /** Whether this page has the Add button. */
    fun adds(e: NavBackStackEntry?) = e == null || place(e).let { it in adding || it == "root" && tab(e) != "account" }
    var settle by mutableStateOf<Asked?>(null)
    /** What Add expense folds back into: the button, or the row it saved. */
    var fold by mutableStateOf("new")
    /** A kept bill on its way to being split, and a scan on its way back from the camera. */
    var bill: Bill? = null
    var scanned by mutableStateOf<Scanned?>(null)
    private var last = "" to 0L
    /** Home slid aside, with the quick look at Insights underneath. */
    lateinit var peek: Peek

    fun tab(e: NavBackStackEntry? = c.currentBackStackEntry) = e?.destination?.hierarchy?.mapNotNull { it.route }?.firstOrNull { it.startsWith("tab-") }?.removePrefix("tab-") ?: "home"
    fun place(e: NavBackStackEntry? = c.currentBackStackEntry) = e?.destination?.route.orEmpty().substringAfter('/').substringBefore('/').substringBefore('?')
    fun go(place: String, from: String = "") {
        val now = System.currentTimeMillis()
        if (last.first == place && now - last.second < 400) return // Two quick taps open one page.
        last = place to now
        c.navigate("${tab()}/$place" + (if (from.isEmpty()) "" else (if ('?' in place) "&" else "?") + "from=${Uri.encode(from)}"))
    }
    fun back() { c.popBackStack() }
    fun show(tab: String) {
        // Tapping the tab you are on goes back to its first page.
        if (tab == tab()) { c.popBackStack("$tab/root", false); return }
        c.navigate("tab-$tab") { popUpTo(c.graph.findStartDestination().id) { saveState = true }; launchSingleTop = true; restoreState = true }
    }
    /** A tab with one page open on it, from anywhere. */
    fun open(tab: String, place: String? = null, from: String = "list") {
        c.navigate("tab-$tab") { popUpTo(c.graph.findStartDestination().id) { saveState = false }; launchSingleTop = true }
        if (place != null) c.navigate("$tab/$place?from=$from")
    }
    /** What a tapped notification is about, with its group behind it. */
    fun open(l: PushLink, s: Store) {
        val personal = l.group != null && l.group == s.personal?.id
        when {
            l.friend != null -> open("home", "person/${l.friend}")
            l.group == null -> open("home", if (l.insights) "insights" else if (l.expense == null) "notifications" else null)
            personal -> open("personal")
            s.group(l.group) != null -> open("groups", "group/${l.group}")
            else -> open("groups")
        }
        l.expense?.let { go("expense/$it", "push") }
    }
    fun add(mode: String = "new", id: String = "") {
        Haptics.add(); fold = "new"
        val e = c.currentBackStackEntry; val before = c.previousBackStackEntry
        fun of(x: NavBackStackEntry?, kind: String) = x?.takeIf { place(it) == kind }?.arguments?.getString("id")
        val event = of(e, "event")
        val group = (if (event != null) e?.arg("group") else null) ?: of(e, "group") ?: of(before, "group") ?: if (tab() == "personal") "personal" else ""
        go("add?mode=$mode&id=$id&group=$group&person=${of(e, "person") ?: ""}&event=${event ?: ""}")
    }
    /** The page Add was opened from, when it lists this expense: that is where it goes back to. */
    private fun listed(e: Expense, personal: String?): String? { val from = c.previousBackStackEntry ?: return null
        return when (val p = place(from)) { "event" -> p.takeIf { from.arg("id") == e.eventId }; "group" -> p.takeIf { from.arg("id") == e.groupId }; "person" -> p.takeIf { e.has(from.arg("id")) }; "all" -> p
            "root" -> "personal".takeIf { tab() == it && e.groupId == personal }; else -> null }
    }
    /** Where it is listed otherwise: its group, Personal, the one other person on it, or All expenses when several share it without a group. */
    private fun home(e: Expense, personal: String?, me: String) = if (e.groupId != null) (if (e.groupId == personal) "personal" else "group") else when (e.others(me).size) { 0 -> "personal"; 1 -> "person"; else -> "all" }
    fun foldInto(e: Expense, personal: String?, me: String) { fold = "expense/${e.id}/${listed(e, personal) ?: home(e, personal, me)}" }
    /** Add folds into the row it made, on the page that lists it. */
    fun saved(e: Expense, personal: String?, me: String) {
        if (listed(e, personal) != null) { back(); return }
        when (home(e, personal, me)) {
            "personal" -> if (tab() == "personal") c.popBackStack("personal/root", false) else open("personal")
            "group" -> open("groups", "group/${e.groupId}")
            "person" -> open("home", "person/${e.others(me).first()}")
            else -> open("home", "all")
        }
    }
}
val LocalNav = compositionLocalOf<Nav> { error("no nav") }
fun NavBackStackEntry.arg(k: String) = arguments?.getString(k).orEmpty()

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable fun Main() {
    val c = rememberNavController(); val nav = remember(c) { Nav(c) }; val s = LocalStore.current; nav.peek = rememberPeek()
    val entry by c.currentBackStackEntryAsState()
    val covered = nav.place(entry).let { it in over || it in forms }; val typing = WindowInsets.ime.getBottom(LocalDensity.current) > 0
    val step = with(LocalDensity.current) { 7.dp.toPx() }
    // 7 dp down decides, so a resting thumb doesn't shrink it.
    val watch = remember { object : NestedScrollConnection {
        var run = 0f
        override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
            if (run * consumed.y < 0) run = 0f
            run += consumed.y
            if (run < -step) nav.shrink()
            return Offset.Zero
        }
    } }
    // An invite or a page asked for from outside.
    LaunchedEffect(s.invite) { s.invite?.let { s.invite = null; nav.go("join?code=$it") } }
    // A tapped notification waits while you are adding an expense or scanning, so nothing half typed is lost.
    val busy = nav.place(entry).let { it == "add" || it == "scan" || it in forms }
    LaunchedEffect(s.push.tapped, busy) { val l = s.push.tapped
        if (l != null && !busy) {
            if (l.group != null && s.group(l.group) == null) s.refresh() // A group you were just added to isn't on this phone yet.
            nav.settle = null; nav.open(l, s); s.push.tapped = null
        }
    }
    // A shared picture opens Add expense, then its scanner, which takes it. One already half typed gets it; a half-made group is finished first.
    val here = nav.place(entry)
    LaunchedEffect(s.shared, here) { if (s.shared != null) when (here) {
        "scan", in forms -> {}
        "add" -> { delay(400); nav.go("scan") }
        else -> { nav.settle = null; nav.add() }
    } }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { s.syncPush() }
    LaunchedEffect(s.data.loaded) { if (s.data.loaded) { if (s.push.asks) { Prefs.pushAsked = true; ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) } else s.syncPush() } }
    CompositionLocalProvider(LocalNav provides nav) { SharedTransitionLayout(Modifier.fillMaxSize().background(P.page)) { val shared = this; CompositionLocalProvider(LocalShared provides shared) { SlidesAside(nav.peek, nav.place(entry) == "root" && nav.tab(entry) == "home" && s.data.loaded) {
        NavHost(c, "tab-home", Modifier.fillMaxSize().nestedScroll(watch),
            enterTransition = { enter(nav, initialState, targetState, false) }, exitTransition = { leave(nav, initialState, targetState, false) },
            popEnterTransition = { enter(nav, initialState, targetState, true) }, popExitTransition = { leave(nav, initialState, targetState, true) }) {
            for (t in tabs) navigation("${t.route}/root", "tab-${t.route}") {
                fun page(route: String, content: @Composable (NavBackStackEntry) -> Unit) = composable("${t.route}/$route", args(route)) { e -> CompositionLocalProvider(LocalVisible provides this, LocalAdds provides nav.adds(e)) { content(e) } }
                page("root") { when (t.route) { "home" -> Home(); "groups" -> Groups(); "personal" -> Personal(); "activity" -> ActivityFeed(); else -> Account() } }
                page("group/{id}?from={from}") { GroupPage(it.arg("id")) }
                page("group-settings/{id}") { GroupSettings(it.arg("id")) }
                page("matching/{id}") { MatchingPage(it.arg("id")) }
                page("balances/{id}") { BalancesPage(it.arg("id")) }
                page("events/{id}") { EventsPage(it.arg("id")) }
                page("event/{id}?group={group}") { EventPage(it.arg("id"), it.arg("group")) }
                page("person/{id}?from={from}") { PersonPage(it.arg("id")) }
                page("person-settings/{id}") { PersonSettings(it.arg("id")) }
                page("expense/{id}?from={from}") { ExpensePage(it.arg("id"), it.arg("from")) }
                page("add?mode={mode}&id={id}&group={group}&person={person}&event={event}") { AddExpense(it.arg("mode"), it.arg("id"), it.arg("group"), it.arg("person"), it.arg("event")) }
                page("scan") { Scanner() }
                page("newgroup") { NewGroup() }
                page("join?code={code}") { JoinGroup(it.arg("code")) }
                page("insights?range={range}&group={group}&category={category}") { InsightsPage(it.arg("range"), it.arg("group"), it.arg("category")) }; page("notifications") { NotificationsPage() }; page("search") { SearchPage() }
                page("all") { AllExpenses() }; page("profile") { ProfilePage() }; page("upi") { UpiPage() }; page("budgets") { BudgetsPage() }; page("recurring") { RecurringPage() }
                page("bills") { BillsPage() }; page("import") { ImportPage() }; page("look") { AppearancePage() }; page("alerts") { AlertsPage() }; page("connectors") { ConnectorsPage() }
            }
        }
        AnimatedVisibility(!covered, with(shared) { Modifier.align(Alignment.BottomCenter).renderInSharedTransitionScopeOverlay(zIndexInOverlay = 1f) }, enter = slideInVertically(Motion.page()) { it } + fadeIn(Motion.fade()), exit = slideOutVertically(Motion.page()) { it } + fadeOut(Motion.fade())) { Bar(nav, nav.tab(entry)) }
        // Add expense and an expense's page grow out of what opened them, so there it only fades.
        val adds = nav.adds(entry); val was = remember { booleanArrayOf(false) }; val plain = remember(adds, covered) { covered || was[0] || Motion.still }; SideEffect { was[0] = covered }
        val corner = TransformOrigin(1f, 1f)
        AnimatedVisibility(adds && !typing, Modifier.align(Alignment.BottomEnd).navigationBarsPadding().padding(end = 16.dp, bottom = 80.dp),
            enter = if (plain) fadeIn(Motion.fade()) else fadeIn(Motion.fade()) + scaleIn(Motion.menu(), 0.6f, corner), exit = if (plain) fadeOut(Motion.fade()) else fadeOut(Motion.fade()) + scaleOut(Motion.fade(), 0.6f, corner)) {
            CompositionLocalProvider(LocalVisible provides this) { AddButton(nav, entry) }
        }
        if (nav.place(entry) !in over) Toasts(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().imePadding().padding(bottom = if (typing) 12.dp else if (covered || !adds) 84.dp else 146.dp))
        nav.settle?.let { a -> SettleUp(a) { nav.settle = null } }
    } } } }
}

// Same tab, new page: 96 dp in from the side. Another tab: one fades through the other. Over everything: the row or button itself grows.
private fun AnimatedContentTransitionScope<NavBackStackEntry>.enter(n: Nav, a: NavBackStackEntry, b: NavBackStackEntry, pop: Boolean): EnterTransition = when {
    n.place(b) in over && !pop -> fadeIn(Motion.fade())
    n.place(a) in over -> EnterTransition.None
    // From the quick look: the full view comes up on the card while it slides back.
    n.peek.showing -> fadeIn(tween(200))
    n.tab(a) != n.tab(b) -> fadeIn(tween(150, 60)) + scaleIn(tween(150, 60), 0.97f)
    pop -> fadeIn(Motion.fade()) + slideInHorizontally(Motion.page()) { -it / 8 }
    else -> fadeIn(Motion.fade()) + slideInHorizontally(Motion.page()) { it / 4 }
}
private fun AnimatedContentTransitionScope<NavBackStackEntry>.leave(n: Nav, a: NavBackStackEntry, b: NavBackStackEntry, pop: Boolean): ExitTransition = when {
    n.place(b) in over && !pop -> ExitTransition.KeepUntilTransitionsFinished
    n.place(a) in over -> fadeOut(Motion.fade())
    n.peek.showing -> fadeOut(tween(200))
    n.tab(a) != n.tab(b) -> fadeOut(tween(60))
    pop -> fadeOut(Motion.fade()) + slideOutHorizontally(Motion.page()) { it / 4 } + scaleOut(Motion.page(), 0.9f)
    else -> fadeOut(Motion.fade()) + slideOutHorizontally(Motion.page()) { -it / 8 }
}
private fun args(route: String): List<NamedNavArgument> = Regex("\\{(\\w+)\\}").findAll(route).map { m ->
    navArgument(m.groupValues[1]) { type = NavType.StringType; if ("={${m.groupValues[1]}}" in route) defaultValue = "" }
}.toList()

@Composable private fun Bar(nav: Nav, here: String) = ShortNavigationBar(containerColor = P.card) { tabs.forEach { t ->
    val on = here == t.route
    ShortNavigationBarItem(on, { if (!on) Haptics.tick(); nav.show(t.route) }, { Glyph(if (on) t.icon else t.outline) }, { CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, LocalDensity.current.fontScale.coerceAtMost(1.25f))) { Text(t.label, maxLines = 1, softWrap = false) } },
        colors = ShortNavigationBarItemDefaults.colors(P.ink, P.ink, P.raised, P.muted, P.muted))
} }

@Composable private fun AddButton(nav: Nav, on: NavBackStackEntry?) = ExtendedFloatingActionButton({ Text("Add expense", style = MaterialTheme.typography.titleMedium, maxLines = 1) }, { Glyph(R.drawable.ic_add) }, { nav.add() },
    Modifier.morph("new", 18.dp).semantics { contentDescription = "Add expense" }, !nav.mini(on), RoundedCornerShape(18.dp), P.action, P.onAction)

/** The frame every reading page shares: a bar that tints as you scroll, a list, and the coin that closes as you pull. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun Page(
    title: String, modifier: Modifier = Modifier, root: Boolean = false, brand: Boolean = false, grouped: Boolean = false, pulls: Boolean = true, onRefresh: (() -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {}, bar: (@Composable () -> Unit)? = null, bottom: Dp = if (LocalAdds.current) 168.dp else 100.dp, footer: (@Composable () -> Unit)? = null, content: LazyListScope.() -> Unit,
) {
    val store = LocalStore.current; val nav = LocalNav.current; val scope = rememberCoroutineScope()
    val scroll = TopAppBarDefaults.pinnedScrollBehavior(); val bg = if (grouped) P.grouped else P.page
    CompositionLocalProvider(LocalCell provides if (grouped) P.cell else P.card) { Column(modifier.fillMaxSize().background(bg).nestedScroll(scroll.nestedScrollConnection).then(if (footer != null) Modifier.imePadding() else Modifier)) {
        if (bar != null) bar() else TopAppBar(
            { if (brand) Row(Modifier.semantics(true) { heading() }, Arrangement.spacedBy(10.dp), Alignment.CenterVertically) { BrandCoin(28.dp); Text("SplitEco", fontWeight = androidx.compose.ui.text.font.FontWeight.Medium) }
              else Text(title, Modifier.semantics { heading() }, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            navigationIcon = { if (!root) RoundButton(R.drawable.ic_arrow_back, "Back") { nav.back() } }, actions = actions, scrollBehavior = scroll,
            colors = TopAppBarDefaults.topAppBarColors(containerColor = bg, scrolledContainerColor = P.card, titleContentColor = P.ink))
        val list = @Composable { LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = 4.dp, bottom = if (footer != null) 24.dp else bottom + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()), content = content) }
        Box(Modifier.weight(1f)) { if (pulls) Pull({ store.refresh(); onRefresh?.invoke() }, list) else list() }
        footer?.let { Box(Modifier.navigationBarsPadding().padding(16.dp, 8.dp)) { it() } }
    } }
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable private fun Pull(refresh: suspend () -> Unit, content: @Composable () -> Unit) {
    var on by remember { mutableStateOf(false) }; val scope = rememberCoroutineScope(); val state = rememberPullToRefreshState()
    LaunchedEffect(state) { var past = false; snapshotFlow { state.distanceFraction >= 1f }.collect { now -> if (now && !past && !on) Haptics.ready(); past = now } }
    PullToRefreshBox(on, { on = true; scope.launch { try { refresh() } finally { on = false } } }, state = state, indicator = {
        val beat = if (on && !Motion.still) rememberInfiniteTransition(label = "beat").animateFloat(0f, 1.3f, infiniteRepeatable(tween(420, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "beat") else null
        Box(Modifier.align(Alignment.TopCenter).pullToRefresh44(state)) { BrandCoin(24.dp) { beat?.value ?: (2.6f * (1 - state.distanceFraction.coerceIn(0f, 1f))) } }
    }) { content() }
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable private fun Modifier.pullToRefresh44(s: PullToRefreshState) = this.graphicsLayer { translationY = (-52 + s.distanceFraction.coerceAtMost(1.4f) * 68) * density; alpha = (s.distanceFraction * 3).coerceIn(0f, 1f); shadowElevation = if (s.distanceFraction > 0) 6.dp.toPx() else 0f; shape = CircleShape }
    .size(44.dp).background(P.raised, CircleShape).wrapContentSize()

/** Every list's other states: loading, failed, empty and offline. */
fun LazyListScope.gate(s: Store, nav: Nav, empty: Boolean, home: Boolean = false, content: LazyListScope.() -> Unit) {
    if (s.offline && s.data.loaded) item("offline") {
        val at = if (s.data.savedAt > 0) Instant.ofEpochMilli(s.data.savedAt).atZone(ZoneId.systemDefault()).toLocalTime().format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT)) else null
        Row(Modifier.padding(16.dp, 8.dp).fillMaxWidth().background(P.raised, RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 9.dp), Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
            Glyph(R.drawable.ic_cloud_off, size = 18.dp, tint = P.ink); Small("You're offline." + (at?.let { " Showing what was saved at $it." } ?: ""), Modifier.weight(1f, false), P.ink, lines = 2)
        }
    }
    when {
        !s.data.loaded && s.failed -> item { EmptyNote("Couldn't load this", "Check your connection, then try again.", "Try again") { s.failed = false; s.refreshSoon(0) } }
        !s.data.loaded -> item { Skeleton(if (home) 4 else 7) }
        empty -> item { if (home) EmptyNote("Welcome to SplitEco", "Start a group for a trip or your flat, then add what you spend.", "Create a group") { nav.go("newgroup") } else EmptyNote("Nothing here yet", "Expenses you share show up here with what you owe each other.", "Add an expense") { nav.add() } }
        else -> content()
    }
}
