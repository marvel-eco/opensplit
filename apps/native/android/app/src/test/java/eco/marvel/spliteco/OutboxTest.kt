package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.*
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OutboxTest {
    private val offline = ApiError("offline", "You're offline.", 0)
    /** A server that answers when it is told to, and keeps what reached it. */
    private class Server : SendSteps {
        val asked = mutableListOf<String>(); val has = LinkedHashMap<String, Expense>(); var fail: ApiError? = null; var failPhoto: ApiError? = null; var gate: CompletableDeferred<Unit>? = null
        /** It arrives, but the answer is lost. */
        var lost = false
        override suspend fun save(i: Sending): Expense {
            asked += "save ${i.row.id} ${i.body.amountCents} ${i.key}"; gate?.await(); fail?.let { throw it }
            // The same id again is the same split, as on the real server.
            val e = if (i.change) i.row else has[i.row.id] ?: i.row; has[e.id] = e
            if (lost) { lost = false; throw ApiError("timeout", "", 0) }
            return e
        }
        override suspend fun keep(i: Sending, photo: ByteArray): String { asked += "photo ${photo.size}"; failPhoto?.let { throw it }; return "bill" }
        override suspend fun link(bill: String, expense: Expense) { asked += "link $bill ${expense.id}" }
        override suspend fun repeat(i: Sending, expense: Expense) { asked += "repeat ${i.repeats}" }
        override suspend fun delete(expense: String) { asked += "delete $expense"; fail?.let { throw it }; has -= expense }
    }
    private val folder: File = Files.createTempDirectory("outbox").toFile(); private val server = Server()
    private val scope = CoroutineScope(Dispatchers.Unconfined + SupervisorJob())
    /** Each wait before another try, let go by the test. */
    private val waits = mutableListOf<Pair<Long, CompletableDeferred<Unit>>>()
    private fun open() = Outbox(folder, scope, server, { ms -> CompletableDeferred<Unit>().also { waits += ms to it }.await() }) {}
    private val outbox = open()
    @After fun clean() { scope.cancel(); folder.deleteRecursively() }

    private fun split(id: String, cents: Long = 100, change: Boolean = false, scan: Scan? = null, repeats: String? = null, at: Long = 1): Sending {
        val body = ExpenseBody("g", "Dinner", Category.Food, "INR", cents, SplitMethod.Equal, "me", participants = listOf(Participant("me"), Participant("asha")), expenseDate = "2026-12-31", notes = "kept")
        val row = Expense(id, "g", "Dinner", Category.Food, "INR", cents, paidByUserId = "me", expenseDate = "2026-12-31", payers = listOf(Payer("me", cents)), shares = listOf(Share("asha", cents)))
        return Sending(if (change) "$id~$cents" else id, "me", body, row, "key-$cents", at, change, draft = DraftState(SplitMode.Shares, listOf("me", "asha"), sharesMap = mapOf("asha" to "2")), scan = scan, repeats = repeats)
    }
    private val written get() = folder.listFiles().orEmpty().map { it.name }.sorted()

    @Test fun isWrittenDownBeforeItIsSent() {
        server.gate = CompletableDeferred(); outbox.add(split("a"))
        assertEquals(listOf("a.json"), written); assertEquals(SendState.Saving, outbox.items.single().state); assertTrue(outbox.sending)
        server.gate!!.complete(Unit)
        assertTrue(outbox.items.single().complete); assertFalse(outbox.sending); assertEquals("nothing left on the phone", emptyList<String>(), written)
        outbox.settled(listOf("a")); assertTrue(outbox.items.isEmpty())
    }
    @Test fun aRefusalStaysWithItsReasonAndIsNeverSentAgainByItself() {
        server.fail = ApiError("validation_failed", "Everyone must be in that group", 422); outbox.add(split("a"))
        outbox.items.single().let { assertEquals(SendState.Refused, it.state); assertEquals("Everyone must be in that group", it.why); assertEquals("2", it.draft!!.sharesMap["asha"]) }
        outbox.wake(); assertEquals(1, server.asked.size); assertTrue(waits.isEmpty())
        val next = open(); next.load("me"); assertEquals("still there after a restart", SendState.Refused, next.items.single().state); assertEquals(1, server.asked.size)
        outbox.discard("a"); assertEquals("nothing to delete", 1, server.asked.size); assertTrue(outbox.items.isEmpty())
    }
    @Test fun offlineItWaitsLongerAndLongerWithTheSameKey() {
        server.fail = offline; outbox.add(split("a"))
        assertEquals("no internet", outbox.items.single().why)
        repeat(7) { waits.last().second.complete(Unit) }
        assertEquals(listOf(2_000L, 4_000, 8_000, 16_000, 32_000, 64_000, 120_000, 120_000), waits.map { it.first })
        server.fail = null; outbox.wake()
        assertTrue(outbox.items.single().complete); assertEquals("one key throughout", 1, server.asked.toSet().size)
    }
    @Test fun aLostAnswerDoesNotAddItTwice() {
        server.lost = true; outbox.add(split("a")); assertEquals(SendState.Waiting, outbox.items.single().state)
        outbox.retry("a"); assertTrue(outbox.items.single().complete); assertEquals(1, server.has.size)
    }
    @Test fun twoInARowGoSideBySide() {
        val gate = CompletableDeferred<Unit>(); server.gate = gate; outbox.add(split("a")); server.gate = null; outbox.add(split("b", 200, at = 2))
        assertEquals(listOf(false, true), outbox.items.map { it.complete }); assertTrue("a refresh waits for the first", outbox.sending)
        gate.complete(Unit); assertTrue(outbox.items.all { it.complete })
    }
    @Test fun aSecondChangeWaitsForTheFirst() {
        val gate = CompletableDeferred<Unit>(); server.gate = gate; outbox.add(split("a", 100, true)); outbox.add(split("a", 200, true, at = 2))
        assertEquals(1, server.asked.size)
        server.gate = null; gate.complete(Unit)
        assertEquals(2, server.asked.size); assertEquals(200, server.has.getValue("a").amountCents)
    }
    @Test fun aPhotoAndARepeatFollowTheSplit() {
        outbox.add(split("a", scan = Scan("receipt"), repeats = "monthly"), ByteArray(5))
        assertEquals(listOf("save a 100 key-100", "photo 5", "link bill a", "repeat monthly"), server.asked); assertEquals(emptyList<String>(), written)
    }
    @Test fun onlyThePhotoIsSentAgain() {
        server.failPhoto = offline; outbox.add(split("a", scan = Scan("receipt")), ByteArray(5))
        outbox.items.single().let { assertEquals("a", it.saved!!.id); assertEquals(SendState.Waiting, it.state) }
        // Closed and opened again.
        outbox.stop(); server.failPhoto = null; server.asked.clear(); val next = open(); next.load("me")
        assertEquals(listOf("photo 5", "link bill a"), server.asked); assertTrue(next.items.single().complete)
    }
    @Test fun aRefusedPhotoLeavesTheSplitAndItsRepeat() {
        server.failPhoto = ApiError("too_large", "Too large", 413); outbox.add(split("a", scan = Scan("receipt"), repeats = "weekly"), ByteArray(5)); waits.last().second.complete(Unit)
        assertEquals("repeat weekly", server.asked.last()); assertTrue(outbox.items.single().complete); assertEquals(emptyList<String>(), written)
    }
    @Test fun closingTheAppLosesNothing() {
        server.gate = CompletableDeferred(); outbox.add(split("b", at = 2)); outbox.add(split("a", at = 1)); server.gate = null
        val next = open(); next.load("someone else"); assertTrue(next.items.isEmpty())
        next.load("me"); assertEquals(listOf("a", "b"), next.items.map { it.id }); assertTrue(next.items.all { it.complete })
        assertEquals("kept", next.items[0].body.notes); assertEquals(SplitMode.Shares, next.items[0].draft!!.uiMethod)
    }
    @Test fun discardedOnItsWayItIsDeletedOnceItArrives() {
        val gate = CompletableDeferred<Unit>(); server.gate = gate; outbox.add(split("a")); outbox.discard("a")
        assertTrue(outbox.items.single().gone); gate.complete(Unit)
        assertEquals("delete a", server.asked.last()); assertTrue(server.has.isEmpty()); assertTrue(outbox.items.isEmpty())
    }
    @Test fun discardedAfterALostAnswerItIsDeletedToo() {
        server.lost = true; outbox.add(split("a")); server.fail = offline; outbox.discard("a"); assertTrue(outbox.items.single().gone)
        server.fail = null; outbox.wake(); assertTrue(server.has.isEmpty()); assertTrue(outbox.items.isEmpty()); assertEquals(emptyList<String>(), written)
    }
    @Test fun whatTheListsHaveIsNotCountedTwice() {
        server.failPhoto = offline; outbox.add(split("a", scan = Scan("receipt")), ByteArray(5)); outbox.settled(listOf("a"))
        assertTrue("its photo is still to come", outbox.items.single().known)
        server.failPhoto = null; outbox.wake(); outbox.settled(listOf("a")); assertTrue(outbox.items.isEmpty())
    }
    @Test fun whichFailuresGoAgain() {
        fun again(status: Int, code: String = "") = ApiError(code, "", status).passes
        assertEquals(listOf(true, true, true, true, false, false, false), listOf(0, 401, 429, 503, 400, 404, 422).map { again(it) }); assertTrue(again(409, "idempotency_conflict")); assertFalse(again(409, "conflict"))
        assertTrue(Regex("exp_[0-9a-f]{24}").matches(newExpenseId())); assertNull(outbox.picture("none"))
    }
}
