package eco.marvel.spliteco

import com.google.zxing.BinaryBitmap
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import eco.marvel.spliteco.core.*
import java.io.File
import java.time.LocalDateTime
import kotlin.math.abs
import kotlinx.serialization.json.*
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** apps/native/shared/payment-card.json, made with the website's own code. */
class PaymentRequestTest {
    private val all = Json.parseToJsonElement(File("../../shared/payment-card.json").readText()).jsonObject
    private fun JsonObject.text(k: String) = get(k)?.jsonPrimitive?.contentOrNull
    private fun JsonObject.list(k: String) = getValue(k).jsonArray.map { it.jsonObject }
    private inline fun <reified T> JsonElement?.read(): T = json.decodeFromJsonElement(this!!)
    private val from = all.text("from")!!; private val to = all.text("to")!!; private val cards = all.list("cards")
    private fun words(c: JsonObject, upi: String?) = CardWords(c["kind"].read(), c["amountCents"].read(), c["sum"].read(), from, to, upi, LocalDateTime.of(2026, 12, 31, 16, 5))
    /** About as wide as real letters are. */
    private fun wide(t: String, size: Float, weight: Int) = t.length * size * (if (weight >= 600) 0.6f else 0.55f)

    @Test fun theCalculation() { assertTrue(cards.size >= 8); cards.forEachIndexed { n, c ->
        val w = words(c, null); val got = sumLines(w.kind, w.cents, w.sum, from, to).map { "${it.label}|${if (it.cents < 0) "-" else if (it.signed) "+" else ""}|${abs(it.cents)}|${it.total}" }
        assertEquals("$n", c.list("lines").map { "${it.text("label")}|${it.text("sign")}|${it.text("cents")}|${it.text("total")}" }, got); assertEquals("$n", c.text("expenses"), countExpenses(w.sum.expenseCount))
    } }
    @Test fun theWords() { val w = all["words"]!!.jsonObject; assertEquals(w.text("ask"), shareWords(RequestKind.Ask, "{amount}", to)); assertEquals(w.text("sent"), shareWords(RequestKind.Sent, "{amount}", to)) }
    @Test fun amountsAsPeopleTypeThem() = all.list("amounts").forEach { a -> assertEquals("${a.text("text")}", a.text("cents")?.toLong(), typedAmount(a.text("text")!!)) }
    /** The squares on the card read back as the payment they stand for. */
    @Test fun theCodeToScan() = all.list("upi").forEach { u ->
        val code = upiCode(u.text("upiId")!!, u.text("name")!!, u["amountCents"].read()); assertEquals(u.text("link"), code)
        val rows = codeSquares(code); val cell = 6; val edge = 4; val side = (rows.size + edge * 2) * cell
        val pixels = IntArray(side * side) { i -> val r = i / side / cell - edge; val c = i % side / cell - edge; if (rows.getOrNull(r)?.getOrNull(c) == true) 0xFF000000.toInt() else 0xFFFFFFFF.toInt() }
        assertEquals(code, QRCodeReader().decode(BinaryBitmap(HybridBinarizer(RGBLuminanceSource(side, side, pixels)))).text)
    }
    @Test fun onlyPeopleWhoOweYou() {
        val names = all["names"].read<Map<String, String>>()
        all.list("groups").forEachIndexed { n, g ->
            val overall = g["overall"].read<Map<String, List<Money>>>(); val (owers, youOwe) = owers(g["transfers"].read(), "me", { names[it] ?: "Someone" }, { overall[it] })
            val want = g.list("owers").map { o -> Ower(o.text("userId")!!, o.text("name")!!, o["owes"].read(), o["joined"].read(), o["ask"]?.takeIf { it !is JsonNull }?.read()) }
            assertEquals("$n", want, owers); assertEquals("$n", g["youOwe"].read<List<String>>(), youOwe)
        }
        val people = listOf("Asha", "Ben", "Meera", "Dev", "Zed"); assertEquals(all["lists"].read<List<String>>(), (1..5).map { nameList(people.take(it)) })
    }
    @Test fun whereARequestStands() {
        val r = PaymentRequest("1", "c", "frn_d", RequestKind.Ask, "INR", 93_300, "sent", createdAt = "", sharedAt = "")
        assertEquals("Not opened yet.", r.words("Dev Rao").second); assertEquals("Dev has opened it.", r.copy(openedAt = "now").words("Dev Rao").second)
        assertEquals("Dev says they've paid ₹500", r.copy(state = "said_paid", saidCents = 50_000).words("Dev Rao").first); assertEquals("https://spliteco.app/pay/c", r.link)
    }
    /** Nothing runs past the edge or over something else, however long the names, the amount and the ID are. */
    @Test fun theLayout() {
        val long = words(cards[0], "a.very.long.name.of.a.person.with.a.business.account@okhdfcbank").let { it.copy(from = "Maximiliana-Wilhelmina X", to = "Bartholomew-Christopher Y", cents = 999_999_999_99, sum = it.sum.copy(groups = List(9) { n -> "A long group name $n" })) }
        (cards.map { words(it, "nila@okhdfcbank") } + long).forEach { w ->
            val l = layoutCard(w, ::wide); val texts = l.parts.filterIsInstance<CardPart.Words>()
            texts.forEach { t -> val n = wide(t.text, t.size, t.weight); val left = if (t.right) t.x - n else t.x; assertTrue("${t.text} at $left", left >= 71f && left + n <= CARD_WIDTH - 71f); assertTrue(t.y <= l.height) }
            texts.groupBy { it.y }.values.filter { it.size == 2 }.forEach { (value, label) -> assertTrue("${label.text} meets ${value.text}", label.x + wide(label.text, label.size, label.weight) < value.x - wide(value.text, value.size, value.weight)) }
            l.parts.filterIsInstance<CardPart.Block>().forEach { b -> assertTrue(b.x >= 0 && b.x + b.w <= CARD_WIDTH && b.y + b.h < texts.last().y) }
            assertEquals(w.kind == RequestKind.Ask && w.sum.currency == "INR", l.parts.any { it is CardPart.Code })
        }
        assertTrue("no code without an ID", layoutCard(words(cards[0], null), ::wide).parts.none { it is CardPart.Code })
    }
}
