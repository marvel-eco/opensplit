package eco.marvel.spliteco

import eco.marvel.spliteco.core.Money
import org.junit.Assert.*
import org.junit.Test

class StandingTest {
    @Test fun `your own currency leads, then the largest`() {
        val l = Standing(listOf(Money("USD", 2_000), Money("GBP", 0), Money("EUR", -900_000), Money("INR", -908_500)), "INR").lines
        assertEquals(listOf("You owe ₹9,085", "You owe €9,000", "You are owed $20"), l.map { "${it.label} ${it.amount}" })
    }
    @Test fun `nothing owed has no lines`() = assertTrue(Standing(listOf(Money("INR", 0)), "INR").lines.isEmpty())
    @Test fun `only a new figure redraws the widget`() {
        val a = Standing(listOf(Money("INR", 5)), "INR", 1)
        assertTrue(a.copy(savedAt = 9).says(a)); assertFalse(a.copy(currency = "USD").says(a)); assertFalse(a.says(null))
    }
}
