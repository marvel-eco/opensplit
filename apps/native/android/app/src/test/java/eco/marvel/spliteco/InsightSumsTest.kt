package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import java.io.File
import java.time.LocalDate
import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** apps/native/shared/insights.json, made with the website's own sums. */
class InsightSumsTest {
    private val all = Json.parseToJsonElement(File("../../shared/insights.json").readText()).jsonObject
    private val today = LocalDate.parse(all.text("today")!!); private val mine = all.text("personal")
    private fun JsonObject.text(k: String) = get(k)?.jsonPrimitive?.contentOrNull
    private inline fun <reified T> JsonElement?.read(): T = json.decodeFromJsonElement(this!!)
    private val expenses = all["expenses"]!!.jsonArray.map { it.jsonObject }.map { x -> Expense(x.text("id")!!, x.text("groupId"), x.text("id")!!, x["category"].read(), x.text("currency")!!, x["amountCents"].read(), paidByUserId = "me", expenseDate = x.text("expenseDate")!!, createdAt = x.text("createdAt")!!, payers = x["payers"].read(), shares = x["shares"].read()) }
    private val cases = all["cases"]!!.jsonArray.map { it.jsonObject }
    private fun question(c: JsonObject): Question { val q = c["query"]!!.jsonObject; return Question(SpendRange.entries.first { it.label == q.text("range") }, q.text("currency")!!, q["personal"].read(), Filters(q.text("groupId"), q.text("personId"), q["category"]?.read(), q.text("basis") == "total")) }
    private fun tally(x: JsonObject) = Tally(x["cents"].read(), x["count"].read())

    @Test fun whatTheWebsiteAddsUp() { assertTrue(cases.size >= 12); cases.forEach { c ->
        val q = question(c); val f = figures(expenses, "me", q, mine, c.text("loadedFrom"), today); val want = c["figures"]!!.jsonObject; val n = "$q"
        assertEquals(n, want["window"].read<Span>(), f.span); assertEquals(n, listOf(want["allCount"].read<Int>(), want["count"].read<Int>()), listOf(f.allCount, f.count)); assertEquals(n, want["total"].read<Long>(), f.total); assertEquals(n, want.text("firstDay"), f.firstDay)
        assertEquals(n, want["categories"]!!.jsonArray.map { it.jsonObject }.map { it["category"].read<Category>() to tally(it) }, f.categories)
        assertEquals(n, want["groups"]!!.jsonArray.map { it.jsonObject }.map { it.text("groupId") to tally(it) }, f.groups); assertEquals(n, want["people"]!!.jsonArray.map { it.jsonObject }.map { it.text("userId")!! to tally(it) }, f.people)
        assertEquals(n, (want["previous"] as? JsonObject)?.let { Before(it.text("start")!!, it.text("end")!!, it["total"].read()) }, f.before)
        assertEquals(n, c["columns"]!!.jsonArray.map { it.jsonObject }.map { SpendColumn(it.text("from")!!, it.text("to")!!, it["cents"].read(), it["count"].read()) }, spendColumns(f, q.range.byWeek, today))
        assertEquals(n, c["largest"]!!.jsonArray.map { it.jsonObject }.map { it.text("id") to it["cents"].read<Long>() }, f.rows.take(5).map { it.e.id to it.cents })
    } }
    /** Home's graph, the quick look and the full view say the same for the last 30 days. */
    @Test fun agreesWithHome() { val f = figures(expenses, "me", Question(SpendRange.M1, "INR"), mine, null, today); val home = spendSeries(spendRows(expenses, "me", "INR"), SpendRange.M1, today).last(); assertEquals(f.total to f.count, home.cents to home.count) }
    @Test fun anAnswerIsUsedOnlyWhenItIsWhatWasAsked() {
        val q = Question(SpendRange.M1, "INR", by = Filters(person = "asha")); val a = Insights(totalCents = 5, count = 1, personId = "asha", groups = listOf(Insights.GroupTotal(null, 5, 1)), people = emptyList())
        assertEquals(5L, a.figures(q)!!.total); assertNull("another question", a.figures(q.copy(by = Filters()))); assertNull("an older server", a.copy(groups = null).figures(q))
    }
    @Test fun inWords() {
        assertEquals("the 30 days before", SpendRange.M1.beforeWords(Before("2026-10-26", "2026-11-24", 1), today)); assertEquals("<1%", percent(1, 1000)); assertEquals("0%", percent(0, 1000)); assertEquals("33%", percent(1, 3))
        assertEquals(LocalDate.parse("2026-02-28"), SpendRange.M3.before(LocalDate.parse("2026-05-31"))!!.second)
    }
    @Test fun theCardOpensPastHalfWayOrOnAFlick() { assertEquals(listOf(false, true, true, false), listOf(opensAfter(100f, 338f, 0f), opensAfter(200f, 338f, 0f), opensAfter(60f, 338f, 900f), opensAfter(300f, 338f, -900f))) }
}
