package eco.marvel.spliteco.core

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import eco.marvel.spliteco.BalanceWidgetProvider
import eco.marvel.spliteco.Standing
import java.io.File
import java.time.LocalDate
import java.util.UUID
import android.util.Base64
import kotlin.math.abs
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/** Everything the screens show, from one moment, so they never disagree. */
@Serializable data class Data(
    val me: User, val groups: List<Group> = emptyList(), val balances: Balances = Balances(), val activity: List<ActivityItem> = emptyList(),
    val expenses: List<Expense> = emptyList(), val settlements: List<Settlement> = emptyList(), val addedFriends: List<Friend> = emptyList(),
    val handles: Map<String, String> = emptyMap(), val notifications: List<AppNotification> = emptyList(), val unread: Int = 0, val loaded: Boolean = false,
    /** Each group's own sums and who pays whom. */
    val ledgers: Map<String, GroupBalances> = emptyMap(), val savedAt: Long = 0,
)
class Notice(val text: String, val failed: Boolean = false, val undo: (() -> Unit)? = null)

/**
 * Everything on screen, in one place. It opens from the last copy on this
 * phone, so the app is never blank, then catches up with the server.
 */
class Store(private val context: Context) : SendSteps {
    enum class Phase { Launching, SignedOut, Ready }
    private val file = File(context.cacheDir, "last.json")
    val scope: CoroutineScope = MainScope()
    val api = Api()
    val push = Push(context, api)
    var phase by mutableStateOf(Phase.Launching); private set
    var data by mutableStateOf(Data(User(""))); private set
    var offline by mutableStateOf(false); private set
    /** The first load didn't work and there is nothing saved to show. */
    var failed by mutableStateOf(false)
    /** The expense that has just been saved, so its row can glow as the page folds into it. */
    var fresh by mutableStateOf<String?>(null)
    /** Where the last split went, for the next one. */
    var lastSplit: LastSplit? = null
    /** Short messages, shown by the shell. */
    var toast by mutableStateOf<Notice?>(null)
    /** An invite to open once you are in. */
    var invite by mutableStateOf<String?>(null)
    /** Who in this phone's contacts is on SplitEco. Kept only while the app is open. */
    var contacts by mutableStateOf<FoundContacts?>(null); private set
    /** The open payment cards you shared, as the pages that show them last read them. */
    var requests by mutableStateOf<List<PaymentRequest>>(emptyList())
    /** Names of people picked from contacts, until the server lists them. */
    private var met by mutableStateOf(mapOf<String, String>())
    /** Expenses older than the newest hundred, fetched for a page that needed them. */
    private var older by mutableStateOf(mapOf<String, Expense>())
    private val received = File(context.cacheDir, "shared-photo")
    /** A picture shared from another app, on its way to the scanner. It waits until you are signed in; one left for more than a day is forgotten. */
    var shared by mutableStateOf(received.takeIf { it.exists() && System.currentTimeMillis() - it.lastModified() < 86_400_000 }); private set
    /** Copied at once: the other app only lends it for a moment. */
    fun receive(from: Uri) { shared = null; scope.launch {
        val ok = withContext(Dispatchers.IO) { runCatching { context.contentResolver.openInputStream(from)!!.use { i -> received.outputStream().use { i.copyTo(it) } } }.isSuccess }
        if (ok) shared = received else { Haptics.error(); say("That picture couldn't be opened.") }
    } }
    fun forgetShared() { shared = null; received.delete() }
    /** The splits this phone is still saving, laid over what the server sent. */
    var sendings by mutableStateOf<List<Sending>>(emptyList()); private set
    val outbox = Outbox(File(context.filesDir, "outbox"), scope, this) { sendings = it }
    /** Saved a moment ago: their rows show a tick. */
    var ticked by mutableStateOf(setOf<String>()); private set
    /** The rows on screen now, so a save that ends somewhere else can say so in words. */
    val onScreen = mutableSetOf<String>()
    /** Something was saved, or a refresh was held back, while saves were on their way. */
    private var behind = false
    init {
        outbox.onSaved = { i ->
            val id = i.shown.id; behind = true; ticked = ticked + id; scope.launch { delay(2_600); ticked = ticked - id }
            if (id in onScreen) Haptics.success() else say("${i.body.description} saved")
        }
        outbox.onStopped = { i ->
            if (i.saved != null) { if (i.state == SendState.Refused) toast = Notice("${i.body.description} is saved, but ${if (i.scan != null || i.bill != null) "its receipt photo isn't" else "repeating it could not be set up"}", true) }
            else if (i.tries == 1 || i.state == SendState.Refused) { Haptics.error(); if (i.shown.id !in onScreen) toast = Notice("${i.body.description} isn't saved yet: ${i.why}", true) }
            if (i.why == "signed out") behind = true
        }
        outbox.onQuiet = { if (behind) refreshSoon(0) }
    }
    /** The code a browser sign-in came back with, or null when it failed. */
    val returned = MutableSharedFlow<String?>(replay = 1)
    private var live: Realtime? = null
    private var soon: Job? = null

    val myId get() = data.me.id

    // Session

    private var launched = false
    /** Called when the app is opened, not when a notification wakes it. */
    fun launch() { if (launched) return; launched = true; scope.launch {
        val token = Prefs.token ?: run { phase = Phase.SignedOut; return@launch }
        withContext(Dispatchers.IO) { runCatching { json.decodeFromString<Data>(file.readText()) }.getOrNull() }?.let { data = it }
        api.token = token; api.org = Prefs.org
        if (myId.isNotEmpty() && api.org != null) { phase = Phase.Ready; outbox.load(myId) }
        try { openSpace() } catch (e: ApiError) {
            when {
                e.status == 401 -> signOut(false)
                myId.isEmpty() -> { phase = Phase.SignedOut; say(e) }
                else -> { offline = true; connect(token) }
            }
            return@launch
        }
        phase = Phase.Ready
        outbox.load(myId)
        connect(token)
        refresh()
    } }

    suspend fun signedIn(token: String) {
        api.token = token
        openSpace()
        Prefs.token = token
        phase = Phase.Ready
        outbox.load(myId)
        connect(token)
        scope.launch { refresh() }
    }

    private suspend fun openSpace() = coroutineScope {
        val profile = async { api.get<ProfileR>("/v1/auth/profile") }
        var orgs = api.get<OrgsR>("/v1/organizations")
        val me = profile.await().user
        if (orgs.organizations.isEmpty()) {
            // The server makes your space at sign-in; this is its documented fallback, same slug rule.
            val slug = ("personal-" + me.id.lowercase().replace(Regex("[^a-z0-9]+"), "-")).take(63)
            runCatching { api.run("POST", "/v1/organizations", buildJsonObject { put("name", me.displayName ?: me.email?.substringBefore('@') ?: "Personal"); put("slug", slug) }) }
            orgs = api.get("/v1/organizations")
        }
        val org = orgs.organizations.firstOrNull()?.id ?: throw ApiError("no_space", "Your account isn't ready yet. Try again in a moment.", 0)
        data = data.copy(me = me)
        Prefs.org = org; api.org = org
    }

    fun signOut(remote: Boolean = true) { scope.launch {
        live?.stop(); live = null; soon?.cancel(); outbox.stop()
        // Never wait long on a slow server to leave.
        if (remote) withTimeoutOrNull(2_500) { push.signOut(); runCatching { api.run("POST", "/v1/auth/logout") } }
        // Still set when the server couldn't be told: the address goes all the same.
        api.token = null; push.signOut()
        Prefs.token = null; Prefs.org = null; api.forget()
        BalanceWidgetProvider.show(context, null)
        contacts = null; met = emptyMap(); older = emptyMap(); lastSplit = null; requests = emptyList()
        if (remote) forgetShared()
        withContext(Dispatchers.IO) { file.delete() }
        phase = Phase.SignedOut
        data = Data(User("")); offline = false
    } }

    // Loading

    suspend fun refresh() {
        // An answer that comes in while a save is on its way may or may not have it, so it waits its turn.
        if (outbox.sending) { behind = true; return }
        val saved = sendings.filter { it.saved != null }.map { it.id }
        try {
            val fresh = coroutineScope {
                val g = async { api.get<GroupsR>("/splits/groups") }; val b = async { api.get<Balances>("/splits/balances") }
                val a = async { api.get<ActivityR>("/splits/activity") }; val e = async { api.get<ExpensesR>("/splits/expenses") }
                val s = async { api.get<SettlementsR>("/splits/settlements") }; val f = async { api.get<FriendsR>("/splits/friends") }
                val h = async { api.get<HandlesR>("/splits/payment-handles") }; val n = async { api.get<NotesR>("/splits/notifications") }
                val notes = n.await()
                // Who owes whom in each group is the server's own sum, simplified when the group simplifies, so every screen says the same.
                val gs = g.await().groups
                val t = gs.filter { it.type != GroupType.Personal }.map { x -> async { x.id to runCatching { api.get<GroupBalances>("/splits/groups/${x.id}/balances") }.getOrNull() } }
                data.copy(groups = gs, balances = b.await(), activity = a.await().items, expenses = e.await().expenses, settlements = s.await().settlements, addedFriends = f.await().friends,
                    handles = h.await().handles.associate { it.userId to it.upiId }, notifications = notes.notifications, unread = notes.unreadCount, loaded = true,
                    ledgers = t.awaitAll().mapNotNull { (id, sums) -> (sums ?: data.ledgers[id])?.let { id to it } }.toMap(), savedAt = System.currentTimeMillis())
            }
            // What changed on this phone while the lists were on their way stays as it is.
            if (outbox.sending) { behind = true; return }
            data = fresh.copy(me = data.me); offline = false; failed = false; behind = false
            // One dated further back than the lists go stays on this phone.
            sendings.filter { i -> i.id in saved && data.expenses.none { it.id == i.shown.id } }.forEach { older = older + (it.shown.id to it.shown) }
            outbox.settled(saved)
            BalanceWidgetProvider.show(context, Standing(data.balances.overallBalances, Currency.preferred, System.currentTimeMillis()))
            persist()
        } catch (e: ApiError) {
            if (e.status == 401) signOut(false) else { failed = !data.loaded; if (e.status == 0) offline = true else say(e) }
        } catch (e: CancellationException) { throw e } catch (e: Exception) { failed = !data.loaded; say(e) }
    }
    private fun persist() { val copy = data; scope.launch(Dispatchers.IO) { runCatching { File(file.path + ".new").run { writeText(json.encodeToString(copy)); renameTo(file) } } } }
    /** Several events in a burst become one refresh. */
    fun refreshSoon(after: Long = 250) { soon?.cancel(); soon = scope.launch { delay(after); refresh() } }
    private fun connect(token: String) { live?.stop(); live = Realtime(api.http, api.base, token, scope) { refreshSoon() }.also { it.start() } }
    fun wake() { if (phase == Phase.Ready) { live?.start(); outbox.wake(); refreshSoon(); syncPush() } }
    fun syncPush() { scope.launch { push.sync() } }

    // Looking things up

    fun group(id: String?) = data.groups.firstOrNull { it.id == id }
    fun expense(id: String?) = expenses.firstOrNull { it.id == id } ?: older[id]?.let(::now)
    /** The newest hundred, with what this phone is still saving. */
    val expenses by derivedStateOf {
        val have = data.expenses.map { it.id }.toSet()
        sendings.filter { !it.change && !it.gone && !it.known && it.shown.id !in have }.map { it.shown }.reversed() + data.expenses.map(::now)
    }
    /** What the spending graphs add up: not what the server refused. */
    val counted by derivedStateOf { val no = sendings.filter { !it.change && it.state == SendState.Refused }.map { it.row.id }.toSet(); if (no.isEmpty()) expenses else expenses.filter { it.id !in no } }
    /** As it will be once a change on its way is saved. */
    private fun now(e: Expense) = sendings.lastOrNull { it.change && !it.known && it.state != SendState.Refused && it.shown.id == e.id }?.shown ?: e
    /** What the server's balances don't have yet. A refused split doesn't count. */
    private val entered by derivedStateOf {
        val left = sendings.filter { !it.known && !it.gone && it.state != SendState.Refused }; val have = data.expenses.map { it.id }.toSet()
        left.filter { !it.change && it.shown.id !in have }.map { Entered(it.shown) } + left.filter { it.change }.map { it.shown.id }.distinct().flatMap { id ->
            val old = data.expenses.firstOrNull { it.id == id } ?: older[id]
            if (old == null) emptyList() else listOf(Entered(old, true), Entered(left.last { it.change && it.shown.id == id }.shown))
        }
    }
    private val sums by derivedStateOf { data.balances.with(entered, myId) }
    /** The split behind a row that is still being saved. */
    fun sending(id: String) = sendings.lastOrNull { !it.gone && it.shown.id == id && !it.complete }
    /** Every split you are both in, as far as this phone knows. */
    fun with(id: String) = (expenses + older.values.map(::now)).distinctBy { it.id }.filter { it.has(id) && it.has(myId) }
    /** As far back as one answer goes. */
    suspend fun fetchWith(id: String) {
        val got = api.get<ExpensesR>("/splits/expenses", mapOf("friendId" to id, "limit" to "250")).expenses
        older = older.filterValues { !(it.has(id) && it.has(myId)) } + got.associateBy { it.id }
    }
    /** One that may be on no list here: an older one, or one a notification is about. */
    suspend fun fetch(id: String): Expense {
        data.expenses.firstOrNull { it.id == id }?.let { return it }
        try { return api.get<ExpenseR>("/splits/expenses/$id").expense.also { older = older + (id to it) } } catch (e: ApiError) { if (e.status == 404) older = older - id; throw e }
    }
    val sharedGroups by derivedStateOf { data.groups.filter { it.type != GroupType.Personal } }
    val personal by derivedStateOf { data.groups.firstOrNull { it.type == GroupType.Personal } }
    fun balances(group: String) = sums.groups.firstOrNull { it.groupId == group }?.actorBalances.orEmpty().filter { it.amountCents != 0L }
    /** Between you and each person in a group. */
    fun pairs(group: String): List<Pair<String, Money>> = data.ledgers[group]?.with(entered.filter { it.e.groupId == group })?.transfers.orEmpty().mapNotNull { t ->
        if (t.toUserId == myId) t.fromUserId to Money(t.currency, t.amountCents) else if (t.fromUserId == myId) t.toUserId to Money(t.currency, -t.amountCents) else null
    }.sortedByDescending { abs(it.second.amountCents) }
    fun balance(group: String) = sums.groups.firstOrNull { it.groupId == group }?.actorBalances.orEmpty().lead
    val overall by derivedStateOf { sums.overallBalances }
    val standing by derivedStateOf { overall.lead }
    /** Everyone you split with: from balances, then people you added yourself. */
    val people by derivedStateOf {
        val known = sums.friends
        (known + data.addedFriends.filter { f -> known.none { it.userId == f.userId } }).sortedByDescending { abs(it.netBalances?.lead?.amountCents ?: 0) }
    }
    fun name(id: String) = if (id == myId) data.me.displayName ?: "You" else people.firstOrNull { it.userId == id }?.displayName
        ?: data.groups.firstNotNullOfOrNull { g -> g.members.firstOrNull { it.userId == id }?.displayName } ?: met[id] ?: "Someone"
    fun full(id: String) = if (id == myId) "You" else name(id)
    fun first(id: String) = if (id == myId) "You" else name(id).trim().substringBefore(' ')

    // Changes

    suspend fun save(b: ExpenseBody, editing: String? = null, key: String = UUID.randomUUID().toString(), moved: Boolean = false): Expense {
        val saved = api.send<ExpenseR>(if (editing == null) "POST" else "PATCH", "/splits/expenses" + (editing?.let { "/$it" } ?: ""), b.body(editing == null || moved), key).expense
        val known = data.expenses.any { it.id == saved.id }
        data = data.copy(expenses = if (known) data.expenses.map { if (it.id == saved.id) saved else it } else if (saved.id in older) data.expenses else listOf(saved) + data.expenses)
        if (saved.id in older) older = older + (saved.id to saved)
        return saved
    }
    /** On screen and written down before this returns; the outbox does the rest, and the system finishes it if the app is closed. */
    fun send(i: Sending, picture: ByteArray? = null) { outbox.add(i, picture); OutboxWorker.ask(context) }

    // The outbox's steps

    override suspend fun save(i: Sending): Expense {
        // Spending of your own goes to Personal, which is made with the first one.
        val b = if (!i.change && i.body.groupId == null && i.row.others(myId).isEmpty()) i.body.copy(groupId = ensurePersonal().id) else i.body
        return api.send<ExpenseR>(if (i.change) "PATCH" else "POST", "/splits/expenses" + if (i.change) "/${i.row.id}" else "", b.body(!i.change || i.moved, i.id.takeIf { !i.change }), i.key).expense
    }
    override suspend fun keep(i: Sending, photo: ByteArray) = keepBill(i.scan!!, photo, "${i.key}-photo")
    override suspend fun link(bill: String, expense: Expense) = link(bill, expense.id)
    override suspend fun repeat(i: Sending, expense: Expense) {
        val b = i.body.copy(groupId = expense.groupId)
        api.run("POST", "/splits/recurring", body {
            put("groupId", b.groupId?.let(::JsonPrimitive) ?: JsonNull); put("description", b.description); put("cadence", i.repeats!!)
            put("nextRunDate", "${Cadence.next(LocalDate.parse(b.expenseDate), i.repeats)}"); put("expenseTemplate", b.body()); put("firstExpenseId", expense.id)
        }, "${i.key}-recurring")
    }
    override suspend fun delete(expense: String) { try { api.run("DELETE", "/splits/expenses/$expense") } catch (e: ApiError) { if (e.status != 404) throw e } }

    /** For the system's background work: everything still waiting, with the app closed. True when nothing is left. */
    suspend fun finishSending(): Boolean {
        if (phase != Phase.Ready) {
            api.token = Prefs.token ?: return true; api.org = Prefs.org ?: return true
            if (myId.isEmpty()) withContext(Dispatchers.IO) { runCatching { json.decodeFromString<Data>(file.readText()) }.getOrNull() }?.let { data = it }
            if (myId.isEmpty()) return true
            outbox.load(myId)
        }
        outbox.wake()
        withTimeoutOrNull(120_000) { while (outbox.sending) delay(200) }
        return outbox.items.none { it.state != SendState.Refused && !it.complete }
    }
    /** Where an expense can move: a personal one into a group, one that's only yours back to Personal. */
    fun homes(e: Expense): List<Group> {
        val mine = personal ?: return emptyList()
        // An expense stays in the space it was added in, so one a friend added can't move into yours.
        if (e.orgId.isNotEmpty() && e.orgId != mine.orgId) return emptyList()
        if (e.groupId == mine.id) return data.groups.filter { it.id != mine.id && it.orgId == mine.orgId }
        return if (e.shares.all { it.userId == myId } && e.payers.all { it.userId == myId }) listOf(mine) else emptyList()
    }
    /** It's split equally with everyone where it lands. */
    suspend fun move(e: Expense, to: Group) {
        api.run("PATCH", "/splits/expenses/${e.id}", body {
            put("groupId", to.id); put("splitMethod", "equal"); put("paidByUserId", myId)
            putJsonArray("participants") { to.members.forEach { m -> addJsonObject { put("userId", m.userId) } } }
        }); refresh()
    }

    /** The row goes at once and the list closes up; Undo stays for five seconds. */
    fun delete(e: Expense) {
        sendings.filter { it.change && it.shown.id == e.id }.forEach { outbox.discard(it.id) }
        val before = data.activity; val old = older[e.id]
        older = older - e.id
        data = data.copy(expenses = data.expenses.filter { it.id != e.id }, activity = before.filter { it.expenseId != e.id })
        fun back() { if (old != null) older = older + (e.id to old); data = data.copy(expenses = if (data.expenses.none { it.id == e.id } && e.id !in older) listOf(e) + data.expenses else data.expenses, activity = before) }
        val gone = scope.async { try { api.run("DELETE", "/splits/expenses/${e.id}"); refreshSoon(); true } catch (x: ApiError) { back(); say(x); false } }
        toast = Notice("${e.description} deleted") {
            back()
            scope.launch { if (gone.await()) { runCatching { api.run("DELETE", "/splits/expenses/${e.id}?restore=1") }.onFailure(::say); refreshSoon() } }
        }
    }

    suspend fun settle(group: String?, from: String, to: String, currency: String, cents: Long, method: String, key: String) =
        api.run("POST", "/splits/settlements", body { put("groupId", group?.let(::JsonPrimitive) ?: JsonNull); put("fromUserId", from); put("toUserId", to); put("currency", currency); put("amountCents", cents); put("paymentMethod", method) }, key)

    // Bills, invites, account

    /** Keeps what was scanned, with its photo, and says which expense it became. */
    suspend fun keepBill(scan: Scan, photo: ByteArray, key: String = UUID.randomUUID().toString()) = api.send<BillR>("POST", "/splits/bills", body { put("scan", drafts.encodeToJsonElement(Scan.serializer(), scan)); put("image", "data:image/jpeg;base64," + Base64.encodeToString(photo, Base64.NO_WRAP)) }, key).bill.id
    suspend fun link(bill: String, expense: String) = api.run("PATCH", "/splits/bills/$bill", body { put("expenseId", expense) })
    /** The link that joins as one person who was added by name. */
    suspend fun personalInvite(user: String, group: String) = joinLink(api.send<InviteR>("POST", "/splits/groups/$group/members/$user/invite", body {}).invite.code)
    fun joinLink(code: String) = "https://spliteco.app/join?code=$code"
    /** Someone added by name is this friend: what they paid and owe in the group becomes the friend's. */
    suspend fun match(person: String, friend: String, group: String) { api.run("POST", "/splits/groups/$group/people/$person/friend", body { put("friendUserId", friend) }); refresh() }
    /** Whoever verifies this number becomes this person; at once when somebody already has it. */
    suspend fun givePhone(person: String, number: String, group: String): GivenR { val r = api.send<GivenR>("PUT", "/splits/groups/$group/people/$person/phone", body { put("phone", number) }); if (r.status == "joined") refresh(); return r }
    suspend fun remove(user: String, group: String) { api.run("DELETE", "/splits/groups/$group/members/$user"); refresh() }
    suspend fun deleteGroup(id: String) { api.run("DELETE", "/splits/groups/$id"); data = data.copy(groups = data.groups.filter { it.id != id }); refreshSoon() }
    suspend fun removeFriend(id: String) { api.run("DELETE", "/splits/friends/$id"); data = data.copy(addedFriends = data.addedFriends.filter { it.userId != id }); refreshSoon() }
    /** Forget first: it removes what is only yours, and needs you still signed in. */
    suspend fun deleteAccount() { api.run("POST", "/splits/account/forget", body {}); api.run("DELETE", "/v1/auth/profile", body { put("confirm", "DELETE") }); outbox.forget(); signOut(false) }

    suspend fun createGroup(name: String, type: GroupType, people: List<Friend>, names: List<String>): Group {
        val g = api.send<GroupR>("POST", "/splits/groups", body {
            put("name", name); put("type", type.id); put("defaultCurrency", Currency.preferred); put("simplifyDebts", true)
            putJsonArray("members") {
                people.forEach { addJsonObject { put("userId", it.userId); put("displayName", it.displayName) } }
                names.forEach { addJsonObject { put("displayName", it) } }
            }
        }).group
        data = data.copy(groups = listOf(g) + data.groups)
        refreshSoon()
        return g
    }
    suspend fun addMember(group: String, name: String, id: String? = null) { api.run("POST", "/splits/groups/$group/members", body { put("displayName", name); id?.let { put("userId", it) } }); refresh() }

    suspend fun findContacts() {
        val (people, hashes) = withContext(Dispatchers.IO) { FoundContacts.read(context).let { it to FoundContacts.hashes(it) } }
        val matches = if (hashes.isEmpty()) emptyList() else api.send<MatchesR>("POST", "/splits/contacts/match", body { putJsonArray("hashes") { hashes.forEach { add(it) } } }).matches
        contacts = withContext(Dispatchers.Default) { FoundContacts(people, matches) }
    }
    /** A contact with the name of someone you already split with is that person, not a second one. */
    fun known(c: ContactPick) = if (c.userId != null) c else people.firstOrNull { it.displayName.equals(c.name, true) }?.let { c.copy(userId = it.userId, avatarUrl = it.avatarUrl) } ?: c
    /** Whoever you picked, ready to split with: someone not on SplitEco is added by name first. */
    suspend fun meet(c: ContactPick): String {
        val f = if (c.userId != null) null else api.send<FriendR>("POST", "/splits/friends", body { put("displayName", c.name) }).friend
        val id = c.userId ?: f!!.userId
        met = met + (id to c.name)
        if (f != null) data = data.copy(addedFriends = data.addedFriends + f)
        return id
    }

    suspend fun update(group: String, name: String? = null, simplify: Boolean? = null) {
        api.run("PATCH", "/splits/groups/$group", body { name?.let { put("name", it) }; simplify?.let { put("simplifyDebts", it) } }); refresh()
    }
    suspend fun ensurePersonal(): Group = data.groups.firstOrNull { it.type == GroupType.Personal }
        ?: api.send<GroupR>("POST", "/splits/personal", body {}).group.also { data = data.copy(groups = data.groups + it) }
    suspend fun remind(id: String, m: Money, group: String? = null, note: String? = null) = api.send<SentR>("POST", "/splits/reminders", body {
        put("toUserId", id); group?.let { put("groupId", it) }; put("amountCents", m.amountCents); put("currency", m.currency); note?.let { put("note", it) }
    }).sent
    fun markRead() { if (data.unread > 0) { data = data.copy(unread = 0); scope.launch { runCatching { api.run("POST", "/splits/notifications/read", body { put("all", true) }) } } } }
    suspend fun rename(name: String) { data = data.copy(me = api.send<ProfileR>("PATCH", "/v1/auth/profile", body { put("displayName", name) }).user); refreshSoon() }
    suspend fun setUpi(upi: String?) {
        api.run("PUT", "/splits/payment-handles/$myId", body { put("upiId", upi?.let(::JsonPrimitive) ?: JsonNull) })
        data = data.copy(handles = if (upi == null) data.handles - myId else data.handles + (myId to upi))
    }
    suspend fun comment(expense: String, text: String) = api.send<CommentR>("POST", "/splits/expenses/$expense/comments", body { put("body", text); put("authorName", data.me.displayName ?: "Someone") }).comment
    suspend fun setPref(id: String, on: Boolean) = api.send<PrefsR>("PUT", "/splits/notification-preferences", body { putJsonObject("preferences") { put(id, on) } }).preferences

    private fun body(b: JsonObjectBuilder.() -> Unit) = buildJsonObject(b)

    fun say(text: String) { toast = Notice(text) }
    fun say(e: Throwable) {
        if (e is CancellationException) return
        Haptics.error()
        toast = Notice((e as? ApiError)?.message ?: "Something went wrong. Try again.", true)
    }
    /** For buttons: run it, and say so if it fails. */
    fun attempt(failed: () -> Unit = {}, block: suspend () -> Unit) = scope.launch {
        try { block() } catch (e: CancellationException) { throw e } catch (e: Exception) { failed(); say(e) }
    }
}

/** A pasted link or a typed code, as the code. */
fun inviteCode(input: String): String {
    val raw = input.trim()
    val inLink = if ("://" in raw) Regex("[?&](?:code|join)=([^&#]+)").find(raw)?.groupValues?.get(1) else null
    return (inLink ?: raw).lowercase().filter { !it.isWhitespace() && it != '-' }
}
