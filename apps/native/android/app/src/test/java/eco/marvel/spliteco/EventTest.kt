package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import org.junit.Assert.*
import org.junit.Test

class EventTest {
    private fun expense(cents: Long, currency: String, paid: String, vararg shares: Pair<String, Long>) = Expense("$cents$currency", null, "x", currency = currency, amountCents = cents, paidByUserId = paid, expenseDate = "2026-12-20",
        payers = listOf(Payer(paid, cents)), shares = shares.map { Share(it.first, it.second) })

    @Test fun addsUpTheMainCurrencyOnly() {
        val t = EventTotals(listOf(expense(900, "INR", "b", "a" to 300, "b" to 300, "c" to 300), expense(600, "INR", "a", "a" to 300, "b" to 300), expense(5000, "USD", "a", "a" to 5000)), "a")
        assertEquals("INR", t.currency); assertEquals(1500, t.total); assertTrue(t.mixed)
        assertEquals(listOf("a" to 0L, "b" to 300L, "c" to -300L), t.people.map { it.id to it.net })
        assertEquals(0, t.person("nobody").net)
    }
    @Test fun nothingYet() { val t = EventTotals(emptyList(), "a"); assertNull(t.currency); assertTrue(t.people.isEmpty()); assertFalse(t.mixed) }
    @Test fun pastOnceItsLastDayIsOver() { val e = GroupEvent("e", "Goa", startDate = "2026-12-20", endDate = "2026-12-24"); assertFalse(e.isPast("2026-12-24")); assertTrue(e.isPast("2026-12-25")) }
}
