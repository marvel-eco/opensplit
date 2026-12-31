package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import java.io.File
import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** apps/native/shared/ready-answers.json, made by the website's tests: the three apps answer alike. */
class ReadyAnswersTest {
    private val all = Json.parseToJsonElement(File("../../shared/ready-answers.json").readText()).jsonObject
    private fun JsonObject.text(k: String) = get(k)?.jsonPrimitive?.contentOrNull
    private fun JsonElement?.ids() = this?.jsonArray?.map { it.jsonPrimitive.content }.orEmpty()
    private fun JsonObject.list(k: String) = get(k)?.jsonArray?.map { it.jsonObject }.orEmpty()
    private fun category(id: String?) = Category.entries.first { it.id == id }
    private val me = all.text("me")!!
    private val groups = all.list("groups").map { g -> Group(g.text("id")!!, g.text("name")!!, GroupType.entries.first { it.id == g.text("type") }, archivedAt = g.text("archivedAt"), members = g.list("members").map { Member(it.text("userId")!!, "") }) }
    private val people = all.list("people").map { Friend(it.text("userId")!!, it.text("displayName")!!) }
    private val expenses = all.list("expenses").map { e -> Expense(e.text("id")!!, e.text("groupId"), e.text("description")!!, category(e.text("category")), "INR", 100, paidByUserId = me, expenseDate = "2026-12-01", createdBy = e.text("createdBy")!!,
        createdAt = e.text("createdAt")!!, deletedAt = e.text("deletedAt"), payers = e.list("payers").map { Payer(it.text("userId")!!, 100) }, shares = e.list("shares").map { Share(it.text("userId")!!, 100) }) }

    @Test fun readyAnswers() = all.list("answers").also { assertTrue(it.isNotEmpty()) }.forEach { x ->
        val want = x.list("answers").map { a -> val w = a["why"]!!.jsonObject
            val why = when (w.text("kind")) { "last" -> Why.Last(w.text("at")!!); "before" -> Why.Before(w.text("at")!!); "people" -> Why.People(w.text("description")!!, w.text("at")!!); "category" -> Why.Usual(category(w.text("category"))); else -> Why.Personal }
            if ("groupId" in a) Answer.In(a.text("groupId")!!, why) else if ("people" in a) Answer.With(a["people"].ids(), why) else Answer.Personal }
        assertEquals(x.text("category"), want, readyAnswers(expenses, groups, me, category(x.text("category"))))
    }
    @Test fun leavesOutWhatCannotBePicked() {
        assertEquals(listOf(Answer.Personal), readyAnswers(emptyList(), groups, me, Category.Food))
        assertTrue(readyAnswers(expenses, groups, me, Category.Food) { it != "ben" }.none { it is Answer.With })
    }
    @Test fun sharedGroups() = all.list("shared").also { assertTrue(it.isNotEmpty()) }.forEach { x -> val who = x["people"].ids()
        assertEquals("$who", x["groups"].ids(), sharedGroups(who, groups, expenses, me).map { it.id })
        assertEquals("$who", x.list("oftenWith").map { it.text("userId")!! to it["groups"]!!.jsonPrimitive.int }, oftenWith(who, groups, me, 4))
    }
    @Test fun typing() {
        all.list("found").also { assertTrue(it.isNotEmpty()) }.forEach { x -> val f = findAnswers(x.text("text")!!, people, groups, me)
            assertEquals(x.text("text"), listOf(x["people"].ids(), x["groups"].ids(), x["of"].ids()), listOf(f.people.map { it.userId }, f.groups.map { it.id }, f.of))
        }
        val many = List(40) { Friend("p$it", "Sam $it") }; val lots = List(30) { Group("g$it", "Sam's trip $it", members = listOf(Member(me, ""), Member("p1", ""))) }
        findAnswers("sam", many, lots, me).let { assertEquals(listOf(3, 2, 0), listOf(it.people.size, it.groups.size, it.of.size)) }
        assertEquals(1, findAnswers("jose", listOf(Friend("j", "José Díaz")), emptyList(), me).people.size)
    }
    @Test fun whereItStarts() {
        assertEquals(all["samePlaceMs"]!!.jsonPrimitive.long, SAME_PLACE_MS)
        val last = LastSplit(1_000_000, "goa", emptyList())
        assertEquals(Start(), startPlace(null, null, null, 5))
        assertEquals(Start("goa", same = true), startPlace(null, null, last, last.at + SAME_PLACE_MS - 1))
        assertEquals(Start(), startPlace(null, null, last, last.at + SAME_PLACE_MS))
        assertEquals(Start(people = listOf("asha", "ben"), same = true), startPlace(null, null, LastSplit(0, null, listOf("asha", "ben")), 60_000))
        assertEquals(Start("flat"), startPlace("flat", null, last, last.at)); assertEquals(Start(people = listOf("dev")), startPlace(null, "dev", last, last.at))
    }
    @Test fun whereItGoes() = all.list("places").also { assertTrue(it.isNotEmpty()) }.forEach { x -> val g = x["group"] as? JsonObject; val says = x["says"]!!.jsonObject
        assertEquals("$x", Destination(says.text("box")!!, says.text("line")!!, says.text("save")!!), destination(g?.text("name"), g?.get("personal")?.jsonPrimitive?.boolean == true, g?.get("size")?.jsonPrimitive?.int ?: 0,
            x["out"].ids(), x["people"].ids(), x["same"]?.jsonPrimitive?.boolean == true))
    }
}
