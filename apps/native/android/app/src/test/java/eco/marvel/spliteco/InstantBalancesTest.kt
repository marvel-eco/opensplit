package eco.marvel.spliteco

import eco.marvel.spliteco.core.*
import java.io.File
import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** apps/native/shared/instant-balances.json, worked out by the server's own sums. */
class InstantBalancesTest {
    private val all = Json.parseToJsonElement(File("../../shared/instant-balances.json").readText()).jsonObject
    private val cases = all.getValue("cases").jsonArray.map { it.jsonObject }
    private inline fun <reified T> JsonElement?.read(): T = json.decodeFromJsonElement(this!!)
    private fun spent(x: JsonObject) = Expense(x["id"].read(), x["groupId"]?.jsonPrimitive?.contentOrNull, "", currency = x["currency"].read(), amountCents = x["amountCents"].read(), paidByUserId = "me", expenseDate = "2026-12-20", payers = x["payers"].read(), shares = x["shares"].read())
    private fun List<Transfer>.sorted() = sortedBy { "$it" }

    @Test fun whatTheServerSaysAMomentLater() { assertTrue(cases.size >= 8); cases.forEachIndexed { n, c ->
        val before = c["before"]!!.jsonObject; val after = c["after"]!!.jsonObject; val new = c["waiting"]!!.jsonArray.map { Entered(spent(it.jsonObject)) }
        val start = Balances(before["overallBalances"].read(), before["friends"].read<List<String>>().map { Friend(it, it) }, listOf(GroupSummary("g", "G", before["group"].read())), before["nets"].read())
        val got = start.with(new, "me")
        assertEquals("$n", after["overallBalances"].read<List<Money>>(), got.overallBalances); assertEquals("$n", after["group"].read<List<Money>>(), got.groups[0].actorBalances)
        assertEquals("$n", after["friends"].read<Map<String, List<Money>>>(), got.friends.associate { it.userId to it.netBalances })
        val ledger = before["ledger"].read<GroupBalances>()
        assertEquals("$n", after["transfers"].read<List<Transfer>>().sorted(), ledger.with(new.filter { it.e.groupId == "g" }).transfers.sorted())
        // Taking the same splits out again is where it started: that is how a change replaces the old version.
        val back = got.with(new.map { it.copy(out = true) }, "me")
        assertEquals("$n", start.overallBalances.toSet(), back.overallBalances.toSet()); assertEquals("$n", start.nets!!.toSet(), back.nets!!.toSet())
    } }
    @Test fun nothingIsGuessed() {
        val e = spent(cases[0]["waiting"]!!.jsonArray[0].jsonObject); val old = Balances(friends = listOf(Friend("asha", "Asha", netBalances = listOf(Money("INR", 5)))))
        assertEquals("without everyone's sums a person's amount stays", listOf(Money("INR", 5)), old.with(listOf(Entered(e)), "me").friends[0].netBalances)
        val open = Entered(e.copy(status = "open")); assertEquals("an open split counts for nothing yet", old, old.with(listOf(open), "me").copy(nets = null))
    }
}
