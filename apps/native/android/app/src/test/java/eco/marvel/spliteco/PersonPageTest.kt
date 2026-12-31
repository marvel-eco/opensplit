package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The cases of tests/web-console-next/src/person-page.test.ts, so both answer alike. */
class PersonPageTest {
    private fun expense(payer: String, vararg owes: Pair<String, Long>, group: String? = null, status: String? = null, currency: String = "INR") = Expense("e", group, "Dinner", currency = currency, amountCents = owes.sumOf { it.second },
        paidByUserId = payer, expenseDate = "2026-12-20", status = status, payers = listOf(Payer(payer, owes.sumOf { it.second })), shares = owes.map { Share(it.first, it.second) })
    private fun payment(from: String, to: String, cents: Long, group: String? = null) = Settlement("p", group, from, to, "INR", cents, settledAt = "2026-12-21T10:00:00Z")
    private val three = expense("me", "me" to 300, "asha" to 300, "ben" to 300)

    @Test fun onlyWhatYouAreBothIn() {
        fun both(e: Expense) = e.has("me") && e.has("asha")
        assertTrue(both(three)); assertFalse(three.has("chitra"))
        assertFalse(both(expense("ben", "asha" to 900))); assertTrue(both(expense("me", "asha" to 900)))
        assertTrue(payment("asha", "me", 1).isBetween("me", "asha")); assertTrue(payment("me", "asha", 1).isBetween("me", "asha")); assertFalse(payment("asha", "ben", 1).isBetween("me", "asha"))
    }
    @Test fun addsUpWhatHasNoGroup() {
        assertEquals(mapOf("INR" to 300L), withoutGroup(listOf(three), emptyList(), "me", "asha"))
        assertEquals(mapOf("INR" to 200L), withoutGroup(listOf(three), listOf(payment("asha", "me", 100)), "me", "asha"))
        assertEquals(mapOf("INR" to -300L, "EUR" to 200L), withoutGroup(listOf(expense("asha", "me" to 300, "asha" to 300), expense("me", "asha" to 200, currency = "EUR")), emptyList(), "me", "asha"))
    }
    @Test fun leavesOutGroupsOpenSplitsAndOthers() {
        assertEquals(emptyMap<String, Long>(), withoutGroup(listOf(expense("me", "asha" to 300, group = "g"), expense("me", "asha" to 300, status = "open")), listOf(payment("asha", "me", 100, "g"), payment("ben", "me", 100)), "me", "asha"))
        assertEquals("paid back in full", emptyMap<String, Long>(), withoutGroup(listOf(three), listOf(payment("asha", "me", 300)), "me", "asha"))
    }
    @Test fun saysWhoItIsWith() { assertEquals(listOf("Asha", "Asha and Ben", "Asha and 2 others"), listOf(listOf("Asha"), listOf("Asha", "Ben"), listOf("Asha", "Ben", "Meera")).map(::withNames)) }
}
