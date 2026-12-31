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
    /** Each group's own list of who pays whom. */
    val transfers: Map<String, List<Transfer>> = emptyMap(),
    /** New expenses that didn't reach the server. They wait in the list until you retry or discard them. */
    val unsent: List<Unsent> = emptyList(), val savedAt: Long = 0,
)
@Serializable data class Unsent(val id: String, val body: ExpenseBody)
class Notice(val text: String, val failed: Boolean = false, val undo: (() -> Unit)? = null)

/**
 * Everything on screen, in one place. It opens from the last copy on this
 * phone, so the app is never blank, then catches up with the server.
 */
class Store(private val context: Context) {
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
        if (myId.isNotEmpty() && api.org != null) phase = Phase.Ready
        try { openSpace() } catch (e: ApiError) {
            when {
                e.status == 401 -> signOut(false)
                myId.isEmpty() -> { phase = Phase.SignedOut; say(e) }
                else -> { offline = true; connect(token) }
            }
            return@launch
        }
        phase = Phase.Ready
        connect(token)
        refresh()
    } }

    suspend fun signedIn(token: String) {
        api.token = token
        openSpace()
        Prefs.token = token
        phase = Phase.Ready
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
        live?.stop(); live = null; soon?.cancel()
        // Never wait long on a slow server to leave.
        if (remote) withTimeoutOrNull(2_500) { push.signOut(); runCatching { api.run("POST", "/v1/auth/logout") } }
        // Still set when the server couldn't be told: the address goes all the same.
        api.token = null; push.signOut()
        Prefs.token = null; Prefs.org = null; api.forget()
        BalanceWidgetProvider.show(context, null)
        contacts = null; met = emptyMap(); older = emptyMap(); lastSplit = null
        if (remote) forgetShared()
        withContext(Dispatchers.IO) { file.delete() }
        phase = Phase.SignedOut
        data = Data(User("")); offline = false
    } }

    // Loading

    suspend fun refresh() {
        try {
            val fresh = coroutineScope {
                val g = async { api.get<GroupsR>("/splits/groups") }; val b = async { api.get<Balances>("/splits/balances") }
                val a = async { api.get<ActivityR>("/splits/activity") }; val e = async { api.get<ExpensesR>("/splits/expenses") }
                val s = async { api.get<SettlementsR>("/splits/settlements") }; val f = async { api.get<FriendsR>("/splits/friends") }
                val h = async { api.get<HandlesR>("/splits/payment-handles") }; val n = async { api.get<NotesR>("/splits/notifications") }
                val notes = n.await()
                // Who owes whom in each group is the server's own sum, simplified when the group simplifies, so every screen says the same.
                val gs = g.await().groups
                val t = gs.filter { it.type != GroupType.Personal }.map { x -> async { x.id to runCatching { api.get<GroupBalances>("/splits/groups/${x.id}/balances").transfers }.getOrNull() } }
                data.copy(groups = gs, balances = b.await(), activity = a.await().items, expenses = e.await().expenses, settlements = s.await().settlements, addedFriends = f.await().friends,
                    handles = h.await().handles.associate { it.userId to it.upiId }, notifications = notes.notifications, unread = notes.unreadCount, loaded = true,
                    transfers = t.awaitAll().mapNotNull { (id, list) -> (list ?: data.transfers[id])?.let { id to it } }.toMap(), savedAt = System.currentTimeMillis())
            }
            // What changed on this phone while the lists were on their way stays as it is.
            data = fresh.copy(me = data.me, unsent = data.unsent); offline = false; failed = false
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
    fun wake() { if (phase == Phase.Ready) { live?.start(); refreshSoon(); syncPush() } }
    fun syncPush() { scope.launch { push.sync() } }

    // Looking things up

    fun group(id: String?) = data.groups.firstOrNull { it.id == id }
    fun expense(id: String?) = data.expenses.firstOrNull { it.id == id } ?: older[id]
    /** Every split you are both in, as far as this phone knows. */
    fun with(id: String) = (data.expenses + older.values).distinctBy { it.id }.filter { it.has(id) && it.has(myId) }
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
    fun balances(group: String) = data.balances.groups.firstOrNull { it.groupId == group }?.actorBalances.orEmpty().filter { it.amountCents != 0L }
    /** Between you and each person in a group. */
    fun pairs(group: String): List<Pair<String, Money>> = data.transfers[group].orEmpty().mapNotNull { t ->
        if (t.toUserId == myId) t.fromUserId to Money(t.currency, t.amountCents) else if (t.fromUserId == myId) t.toUserId to Money(t.currency, -t.amountCents) else null
    }.sortedByDescending { abs(it.second.amountCents) }
    fun balance(group: String) = data.balances.groups.firstOrNull { it.groupId == group }?.actorBalances.orEmpty().lead
    val standing by derivedStateOf { data.balances.overallBalances.lead }
    /** Everyone you split with: from balances, then people you added yourself. */
    val people by derivedStateOf {
        val known = data.balances.friends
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
    suspend fun repeat(b: ExpenseBody, first: Expense, cadence: String, key: String) {
        try {
            api.run("POST", "/splits/recurring", body {
                put("groupId", b.groupId?.let(::JsonPrimitive) ?: JsonNull); put("description", b.description); put("cadence", cadence)
                put("nextRunDate", "${Cadence.next(LocalDate.parse(b.expenseDate), cadence)}"); put("expenseTemplate", b.body()); put("firstExpenseId", first.id)
            }, "$key-recurring")
        } catch (e: ApiError) { say("${b.description} was added, but repeating it could not be set up.") }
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
        val before = data.activity; val old = older[e.id]
        older = older - e.id
        data = data.copy(expenses = data.expenses.filter { it.id != e.id }, activity = before.filter { it.expenseId != e.id })
        fun back() { if (old != null) older = older + (e.id to old); data = data.copy(expenses = if (expense(e.id) == null) listOf(e) + data.expenses else data.expenses, activity = before) }
        val gone = scope.async { try { api.run("DELETE", "/splits/expenses/${e.id}"); refreshSoon(); true } catch (x: ApiError) { back(); say(x); false } }
        toast = Notice("${e.description} deleted") {
            back()
            scope.launch { if (gone.await()) { runCatching { api.run("DELETE", "/splits/expenses/${e.id}?restore=1") }.onFailure(::say); refreshSoon() } }
        }
    }

    fun keep(b: ExpenseBody, key: String) { if (data.unsent.none { it.id == key }) { data = data.copy(unsent = listOf(Unsent(key, b)) + data.unsent); persist() } }
    fun discard(id: String) { data = data.copy(unsent = data.unsent.filter { it.id != id }); persist() }
    /** The same key as the first try, so it can't be added twice. */
    fun retry(u: Unsent) = attempt { save(u.body, key = u.id); discard(u.id); Haptics.success(); say("${u.body.description} saved"); refreshSoon() }

    suspend fun settle(group: String?, from: String, to: String, currency: String, cents: Long, method: String, key: String) =
        api.run("POST", "/splits/settlements", body { put("groupId", group?.let(::JsonPrimitive) ?: JsonNull); put("fromUserId", from); put("toUserId", to); put("currency", currency); put("amountCents", cents); put("paymentMethod", method) }, key)

    // Bills, invites, account

    /** Keeps what was scanned, with its photo, and says which expense it became. */
    suspend fun keepBill(scan: Scan, photo: ByteArray) = api.send<BillR>("POST", "/splits/bills", body { put("scan", drafts.encodeToJsonElement(Scan.serializer(), scan)); put("image", "data:image/jpeg;base64," + Base64.encodeToString(photo, Base64.NO_WRAP)) }).bill.id
    suspend fun link(bill: String, expense: String) = api.run("PATCH", "/splits/bills/$bill", body { put("expenseId", expense) })
    /** The link that joins as one person who was added by name. */
    suspend fun personalInvite(user: String, group: String) = joinLink(api.send<InviteR>("POST", "/splits/groups/$group/members/$user/invite", body {}).invite.code)
    fun joinLink(code: String) = "https://spliteco.app/join?code=$code"
    suspend fun remove(user: String, group: String) { api.run("DELETE", "/splits/groups/$group/members/$user"); refresh() }
    suspend fun deleteGroup(id: String) { api.run("DELETE", "/splits/groups/$id"); data = data.copy(groups = data.groups.filter { it.id != id }); refreshSoon() }
    suspend fun removeFriend(id: String) { api.run("DELETE", "/splits/friends/$id"); data = data.copy(addedFriends = data.addedFriends.filter { it.userId != id }); refreshSoon() }
    /** Forget first: it removes what is only yours, and needs you still signed in. */
    suspend fun deleteAccount() { api.run("POST", "/splits/account/forget", body {}); api.run("DELETE", "/v1/auth/profile", body { put("confirm", "DELETE") }); signOut(false) }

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
    suspend fun remind(id: String, m: Money) = api.send<SentR>("POST", "/splits/reminders", body { put("toUserId", id); put("amountCents", m.amountCents); put("currency", m.currency) }).sent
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
