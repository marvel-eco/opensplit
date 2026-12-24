package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.Tint
import java.io.File
import java.time.LocalDate
import kotlin.math.abs
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SplitMathTest {
    private fun type(keys: String) = keys.fold("") { t, k -> Amount.press(k.toString(), t) }

    @Test fun keysOnlyMakeAmounts() {
        assertEquals("12.34", type("12.345")); assertEquals("5", type("05")); assertEquals("0.5", type(".5")); assertEquals("7×", type("7+×")); assertEquals("", type("+")); assertEquals("1", type("12⌫")); assertEquals("1.5+2.5", type("1.5+2.5"))
    }
    @Test fun amountsRoundTrip() { for (c in listOf(5L, 100L, 1005L, 123_456L)) assertEquals(c, Amount.cents(Amount.text(c))) }
    @Test fun saysWhatIsLeft() {
        val p = listOf("a", "b")
        val d = Division(SplitMode.Exact, p, exact = mapOf("a" to "6", "b" to "0"))
        assertEquals("$4 left to split", d.problem(1000, "USD")); assertEquals("$1 too much", d.problem(500, "USD")); assertNull(d.problem(600, "USD"))
        assertEquals("16.67% left to split", Division(SplitMode.Percentage, p, percent = mapOf("a" to "33.33", "b" to "50")).problem(100, "USD"))
        assertEquals("Extras are more than the total", Division(SplitMode.Adjust, p, extra = mapOf("a" to "20")).problem(1000, "USD"))
        assertEquals("Add the items first", Division(SplitMode.Items, p).problem(1000, "USD"))
    }
    @Test fun extrasComeOffTheTop() { assertEquals(mapOf("a" to 700L, "b" to 300L), Division(SplitMode.Adjust, listOf("a", "b"), extra = mapOf("a" to "4")).parts(1000)) }
    @Test fun peopleWithNoSharesAreLeftOut() { assertEquals(listOf("b"), Division(SplitMode.Shares, listOf("a", "b"), shares = mapOf("a" to "0")).inputs(100).map { it.userId }) }
    /** Edits leave the group out, and "none" is said rather than skipped, or the server would keep the old value. */
    @Test fun whatIsSent() {
        val b = ExpenseBody("g", "x", Category.Food, "INR", 100, SplitMethod.Equal, "me", participants = listOf(Participant("me")), expenseDate = "2026-12-24")
        val new = b.body(); val edit = b.body(false)
        assertTrue("groupId" in new); assertFalse("groupId" in edit)
        for (k in listOf("notes", "eventId", "draftState", "status", "splitMethod")) assertTrue(k, k in edit)
        val open = b.copy(status = "open", draftState = Division(people = listOf("me")).draft).body().getValue("draftState").jsonObject
        assertEquals(setOf("uiMethod", "selectedIds", "exactMap", "pctMap", "sharesMap", "adjMap", "billItems", "billAdjs"), open.keys)
    }
    @Test fun serverSentencesReadWell() { assertEquals("Ben paid ₹15,000 and ₹20.50", "Ben paid ₹15000.00 and ₹20.50".tidyAmounts) }
    /** Same answers as personTint in the web console, so nobody changes colour between apps. */
    @Test fun tintsMatchTheWeb() { assertEquals(5, Tint.index("usr_asha")); assertEquals(3, Tint.index("usr_01hzy3")); assertEquals(0, Tint.index("frn_kabir")) }
    @Test fun initials() { assertEquals("AR", Tint.initials("Asha Rao")); assertEquals("B", Tint.initials("Ben")); assertEquals("K", Tint.initials("Kabir (flat)")); assertEquals("", Tint.initials("123")) }

    // The same examples the website and the iPhone app are held to: apps/native/shared/money-examples.json.
    @Serializable class A(val text: String, val cents: Long)
    @Serializable class S(val total: Long, val method: String, val people: List<Participant>, val owed: Map<String, Long>? = null)
    @Serializable class B(val items: List<BillItem>, val adjustments: List<BillAdjustment>, val owed: Map<String, Long>, val subtotal: Long, val total: Long, val problems: Int)
    @Serializable class V(val range: String, val values: List<Long>)
    @Serializable class G(val category: String, val spentCents: Long, val limitCents: Long, val fraction: Double, val overCents: Long, val projectedCents: Long? = null)
    @Serializable class L(val text: String, val cents: Long? = null)
    @Serializable class Row(val id: String, val cents: Long)
    @Serializable class R(val other: String? = null, val rows: List<Row>)
    @Serializable class Examples(val now: String, val amounts: List<A>, val splits: List<S>, val bills: List<B>, val expenses: List<Expense>, val series: List<V>, val budgets: List<G>, val limits: List<L>, val breakdowns: List<R>)
    private val file by lazy { json.decodeFromString<Examples>(File("../../shared/money-examples.json").readText()) }

    @Test fun sharedAmounts() { for (a in file.amounts) assertEquals(a.text, a.cents, Amount.cents(a.text)) }
    @Test fun sharedSplits() {
        var checked = 0
        for (s in file.splits) {
            val owed = s.owed ?: continue; val mode = SplitMode.entries.firstOrNull { it.id == s.method } ?: continue
            fun map(f: (Participant) -> String?) = s.people.mapNotNull { p -> f(p)?.let { p.userId to it } }.toMap()
            val d = Division(mode, s.people.map { it.userId }, exact = map { it.exactCents?.let(Amount::text) }, percent = map { it.percentage?.toString() }, shares = map { it.shares?.toString() })
            assertEquals("${s.method} ${s.total}", owed, d.parts(s.total)); checked++
        }
        assertTrue(checked > 5)
    }
    @Test fun sharedBills() { for (b in file.bills) assertEquals(Itemized(b.owed, b.subtotal, b.total, b.problems), itemize(b.items, b.adjustments, emptyList())) }
    /** No receipt: the items and tax are typed in, and the total they add up to is the expense's amount. */
    @Test fun typedBill() {
        val one = ItemShare()
        val d = Division(SplitMode.Items, listOf("a", "b"), items = listOf(BillItem(name = "Pizza", totalText = "300", shares = mapOf("a" to one, "b" to one)), BillItem(name = "Beer", totalText = "150.50", shares = mapOf("b" to one))),
            adjustments = listOf(BillAdjustment(mode = "pct", valueText = "10"), BillAdjustment(kind = "discount", label = "Discount", valueText = "50")))
        val bill = itemize(d.items, d.adjustments, d.people)
        assertEquals(44555L, bill.total); assertNull(d.problem(bill.total, "INR"))
        assertEquals(bill.total, d.inputs(bill.total).sumOf { it.exactCents ?: 0 })
    }
    /** Ben had two of the three slices; then Asha pays a fixed part and the others share the rest. */
    @Test fun differentSharesOfAnItem() {
        var pizza = BillItem(name = "Pizza", totalText = "300", shares = mapOf("a" to ItemShare(), "b" to ItemShare().step(1.0, 30000).step(1.0, 30000)))
        assertTrue(pizza.uneven); assertEquals(mapOf("a" to 10000L, "b" to 20000L), pizza.amounts(listOf("a", "b")).first.toMap())
        pizza = pizza.copy(shares = pizza.shares + mapOf("a" to ItemShare().measured("exact", 10000, 30000).set(60.0, 30000), "c" to ItemShare()))
        assertEquals(mapOf("a" to 6000L, "b" to 16000L, "c" to 8000L) to 0L, pizza.amounts(listOf("a", "b", "c")).let { it.first.toMap() to it.second })
        pizza = pizza.copy(shares = mapOf("a" to ItemShare("pct", 5000), "b" to ItemShare("pct", 3000)))
        assertEquals(6000L, pizza.amounts(listOf("a", "b")).second)
        assertEquals(500L, ItemShare(value = 500).step(-1.0, 100).value); assertEquals(30000L, ItemShare("exact", 0).set(500.0, 30000).value)
    }
    @Test fun sharedSpending() {
        val now = LocalDate.parse(file.now); val rows = spendRows(file.expenses, "me", "INR")
        for (s in file.series) assertEquals(s.range, s.values, spendSeries(rows, SpendRange.entries.first { it.label == s.range }, now).map { it.cents })
        for (b in file.budgets) {
            val u = budgetUse(rows, b.category, b.limitCents, now)
            assertEquals(b.category, listOf(b.spentCents, b.overCents, b.projectedCents), listOf(u.spent, u.over, u.projected)); assertTrue(abs(u.fraction - b.fraction) < 1e-9)
        }
        for (l in file.limits) assertEquals(l.text, l.cents, budgetLimit(l.text))
    }
    @Test fun sharedBetweenTwo() { for (b in file.breakdowns) for (r in b.rows) file.expenses.firstOrNull { it.id == r.id }?.let { e -> assertEquals(r.id, r.cents, b.other?.let { e.between("me", it) } ?: e.net("me")) } }
}
