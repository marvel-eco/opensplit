package eco.marvel.spliteco.core

import java.io.File
import java.security.SecureRandom
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Saving: on its way. Waiting: it goes again by itself. Refused: the server said no, and only you can change that. */
@Serializable enum class SendState { Saving, Waiting, Refused }

/** A split this phone is still saving: the whole form, so nothing typed is lost if the app closes. */
@Serializable data class Sending(
    /** For a new split, the expense's own id, made here; however often it is sent, the server saves it once. */
    val id: String, val user: String, val body: ExpenseBody,
    /** What its row shows, with the shares the server will work out. */
    val row: Expense, val key: String, val at: Long,
    /** It changes an expense the server has; [moved] into another group. */
    val change: Boolean = false, val moved: Boolean = false,
    /** How it was divided, to open the form again as it was. */
    val draft: DraftState? = null,
    /** The scan it came from: a kept bill, or one still to be kept with its photo, which has a file of its own. */
    val bill: String? = null, val scan: Scan? = null,
    val repeats: String? = null, val state: SendState = SendState.Saving, val why: String = "",
    /** Times it was sent without an answer. */
    val tries: Int = 0,
    /** The server has the expense; only its photo or its repeat is left. */
    val saved: Expense? = null,
    /** Discarded, but it may have arrived: the server is asked to delete it. */
    val gone: Boolean = false,
    /** The lists and balances on this phone have it already. */
    val known: Boolean = false,
) {
    val shown get() = saved ?: row
    /** The server has all of it. */
    val complete get() = saved != null && bill == null && scan == null && repeats == null && !gone
}

fun newExpenseId(): String { val b = ByteArray(12); SecureRandom().nextBytes(b); return "exp_" + b.joinToString("") { "%02x".format(it) } }
/** Milliseconds before the next try: 2 s, then longer and longer, at most 2 minutes. */
fun retryDelay(tries: Int) = (2000L shl (tries - 1).coerceIn(0, 6)).coerceAtMost(120_000)
/** Whether a failed send goes again by itself: no answer, or the server's own trouble. */
val ApiError.passes get() = status < 400 || status >= 500 || status in setOf(401, 408, 425, 429) || status == 409 && code == "idempotency_conflict"

/** The steps of a save, as the server takes them. */
interface SendSteps {
    suspend fun save(i: Sending): Expense
    /** Keeps the scan with its photo, and says as which bill. */
    suspend fun keep(i: Sending, photo: ByteArray): String
    suspend fun link(bill: String, expense: Expense)
    suspend fun repeat(i: Sending, expense: Expense)
    /** Gone already is fine too. */
    suspend fun delete(expense: String)
}

/**
 * The splits this phone is still saving. Each is written to its own file before the Add expense window closes, and leaves once the server has all of
 * it. Splits go side by side; a change waits for the one before it to the same expense.
 */
class Outbox(private val folder: File, private val scope: CoroutineScope, private val steps: SendSteps, private val pause: suspend (Long) -> Unit = { delay(it) }, private val changed: (List<Sending>) -> Unit) {
    /** The server took the expense itself. */
    var onSaved: (Sending) -> Unit = {}
    /** It stopped: it waits, or was refused. */
    var onStopped: (Sending) -> Unit = {}
    /** Nothing is on its way any more. */
    var onQuiet: () -> Unit = {}

    var items = emptyList<Sending>(); private set
    private val busy = HashSet<String>(); private val timers = HashMap<String, Job>()
    /** A save is on its way, so an answer that comes in now may or may not have it. */
    val sending get() = busy.isNotEmpty()

    private fun file(id: String) = File(folder, "${id.replace('~', '-')}.json"); private fun photo(id: String) = File(folder, "${id.replace('~', '-')}.jpg")
    private fun show(l: List<Sending>) { items = l; changed(l) }
    private fun get(id: String) = items.firstOrNull { it.id == id }
    private fun put(i: Sending): Sending { write(i); show(items.map { if (it.id == i.id) i else it }); return i }
    /** Whole or not at all: a new file takes the old one's place. */
    private fun write(i: Sending) { runCatching { folder.mkdirs(); val f = file(i.id); File(f.path + ".new").run { writeText(format.encodeToString(Sending.serializer(), i)); renameTo(f) } } }
    private fun drop(id: String) { timers.remove(id)?.cancel(); file(id).delete(); photo(id).delete(); show(items.filter { it.id != id }) }

    /** What was still waiting when the app was last open, oldest first. Everything but a refusal starts over. */
    fun load(user: String) {
        val left = folder.listFiles { f -> f.name.endsWith(".json") }.orEmpty().mapNotNull { f -> runCatching { format.decodeFromString(Sending.serializer(), f.readText()) }.getOrNull() }
            .filter { i -> i.user == user && get(i.id) == null && !(i.complete && file(i.id).delete()) }.sortedBy { it.at }.map { if (it.state == SendState.Refused) it else it.copy(state = SendState.Saving, why = "", tries = 0) }
        if (left.isEmpty()) return
        show(left + items); left.forEach { run(it.id) }
    }
    /** Written down, on screen and on its way, all before this returns. */
    fun add(i: Sending, picture: ByteArray? = null) {
        if (picture != null) runCatching { folder.mkdirs(); photo(i.id).writeBytes(picture) }
        write(i); show(items + i); run(i.id)
    }
    fun picture(id: String) = photo(id).takeIf { it.exists() }?.readBytes()
    /** Sends everything that waits now. */
    fun wake() { items.filter { it.state == SendState.Waiting }.forEach { run(it.id) } }
    fun retry(id: String) = run(id, asked = true)
    fun discard(id: String) {
        val i = get(id) ?: return
        // Sent before, so it may be there although no answer came.
        if (!i.change && i.saved == null && i.state != SendState.Refused && (id in busy || i.tries > 0)) { put(i.copy(gone = true)); run(id) } else drop(id)
    }
    /** Signed out: it stays on this phone for when the same person is back. */
    fun stop() { timers.values.forEach { it.cancel() }; timers.clear(); show(emptyList()) }
    fun forget() { stop(); folder.listFiles().orEmpty().forEach { it.delete() } }

    /** The lists on screen were read after these had been saved. */
    fun settled(ids: Collection<String>) { if (ids.isNotEmpty()) show(items.map { if (it.id in ids) it.copy(known = true) else it }.filterNot { it.known && it.complete }) }

    private fun run(id: String, asked: Boolean = false) {
        val i = get(id) ?: return
        if (id in busy || i.complete || i.state == SendState.Refused && !asked) return
        if (items.takeWhile { it.id != id }.any { it.row.id == i.row.id && it.saved == null && it.state != SendState.Refused }) return
        busy += id; timers.remove(id)?.cancel()
        if (i.state != SendState.Saving) put(i.copy(state = SendState.Saving, why = ""))
        scope.launch {
            var again = 0L
            try { send(id) } catch (e: CancellationException) { throw e } catch (e: Exception) { again = stopped(id, e as? ApiError ?: ApiError("unknown", "Something went wrong. Try again.", 0)) } finally { busy -= id }
            if (again > 0) timers[id] = scope.launch { pause(again); timers.remove(id); run(id) }
            // Discarded while it was on its way, or a change that waited for this one.
            items.filter { it.id !in busy && it.state == SendState.Saving && !it.complete }.forEach { run(it.id) }
            if (busy.isEmpty()) onQuiet()
        }
    }

    private suspend fun send(id: String) {
        fun now() = get(id)
        val first = now() ?: return
        if (first.gone) { steps.delete(first.shown.id); drop(id); return }
        if (first.saved == null) {
            val e = steps.save(first); val i = now() ?: return
            if (i.gone) { put(i.copy(saved = e)); return }
            onSaved(put(i.copy(saved = e)))
        }
        now()?.let { i -> if (i.scan != null) { val p = photo(id).takeIf { it.exists() }?.readBytes(); put(i.copy(scan = null, bill = p?.let { steps.keep(i, it) })); photo(id).delete() } }
        now()?.let { i -> if (i.bill != null) { steps.link(i.bill, i.saved!!); put(i.copy(bill = null)) } }
        now()?.let { i -> if (i.repeats != null) { steps.repeat(i, i.saved!!); put(i.copy(repeats = null)) } }
        file(id).delete()
    }

    /** What to do about a failure; how long to wait before it goes again, or 0. */
    private fun stopped(id: String, e: ApiError): Long {
        val i = get(id) ?: return 0
        if (i.gone) { if (e.passes) { put(i.copy(state = SendState.Waiting, tries = i.tries + 1)); return retryDelay(i.tries + 1) }; drop(id); return 0 }
        val said = i.copy(state = if (e.passes) SendState.Waiting else SendState.Refused, why = why(e), tries = i.tries + 1)
        onStopped(said)
        if (e.passes) { put(said); return retryDelay(said.tries) }
        if (i.saved == null) { put(said); return 0 }
        // The expense is in; only its photo or its repeat was refused, and sending that again won't help.
        val rest = if (i.scan != null || i.bill != null) i.copy(scan = null, bill = null) else i.copy(repeats = null)
        photo(id).delete(); put(rest); if (rest.complete) file(id).delete()
        return if (rest.complete) 0 else 1
    }
    private fun why(e: ApiError) = when { e.code == "timeout" -> "no answer yet"; e.status == 0 -> "no internet"; e.status == 401 -> "signed out"; e.passes -> "the server is busy"; else -> e.message }

    private companion object { val format = Json { ignoreUnknownKeys = true; coerceInputValues = true } }
}
