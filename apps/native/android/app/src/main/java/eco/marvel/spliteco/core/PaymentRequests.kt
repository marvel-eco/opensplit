package eco.marvel.spliteco.core

import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import com.google.zxing.qrcode.encoder.Encoder
import java.text.Collator
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// Asking someone without an account to pay, or telling them you have (lib/payment-request.ts, payment-card.ts, remind-everyone.ts).
// The server makes the link; the words and sums here are the website's own, held to apps/native/shared/payment-card.json.

/** How the balance between the two of you adds up, from your side: `balance = lent - borrowed - settled + evened`. */
@Serializable data class PairSum(
    val currency: String,
    /** Above zero when they owe you. */
    val balanceCents: Long,
    val lentCents: Long = 0, val borrowedCents: Long = 0,
    /** What they have paid you back, less what you paid them. */
    val settledCents: Long = 0,
    /** What was evened out through other people in a group. */
    val evenedCents: Long = 0,
    val expenseCount: Int = 0, val expenseTotalCents: Long = 0, val groups: List<String> = emptyList(), val withoutGroup: Boolean = false,
)
@Serializable enum class RequestKind { @SerialName("ask") Ask, @SerialName("sent") Sent }
/** A card you shared with someone who hasn't joined. */
@Serializable data class PaymentRequest(
    val id: String,
    /** The secret in the link. */
    val code: String,
    val personUserId: String, val kind: RequestKind, val currency: String, val amountCents: Long,
    /** sent, opened, said_paid, confirmed or cancelled. */
    val state: String, val saidCents: Long? = null, val createdAt: String,
    /** The same as [createdAt] until the link is shared again. */
    val sharedAt: String, val openedAt: String? = null, val notYetAt: String? = null,
) {
    val link get() = "https://spliteco.app/pay/$code"
    /** What its panel on their page says: a headline, and where it stands. */
    fun words(name: String): Pair<String, String> {
        val who = firstName(name); val money = (saidCents ?: amountCents).moneyExact(currency)
        if (state == "said_paid") return "$who says they've paid $money" to "Check your bank or UPI app first. Did it arrive?"
        val seen = if (openedAt == null) "Not opened yet." else "$who has opened it."
        return if (kind == RequestKind.Ask) "Request for $money shared" to (if (notYetAt == null) seen else "You said the money hadn't come. $who can see that on the link.")
        else "Told $who you sent $money" to (if (notYetAt == null) "$seen It clears when they confirm." else "$who says it hasn't arrived yet. Check the payment in your bank or UPI app.")
    }
}

private val gaps = Regex("\\s+")
fun firstName(name: String) = name.trim().split(gaps).first().ifEmpty { name }

/** [signed]: whether it says "+" when it is added; the first line and the totals stand on their own. [total]: the last line, what the card is for. */
data class SumLine(val label: String, /** Below zero for what comes off. */ val cents: Long, val signed: Boolean = false, val total: Boolean = false) {
    fun value(currency: String) = (if (cents < 0) "− " else if (signed) "+ " else "") + cents.money(currency)
}
/** How the amount adds up, line by line. What was evened out through others in a group has a line of its own, and so does the whole when the card asks for part of it. */
fun sumLines(kind: RequestKind, cents: Long, sum: PairSum, from: String, to: String): List<SumLine> = buildList {
    val a = firstName(from); val b = firstName(to); val ask = kind == RequestKind.Ask; val dir = if (ask) 1 else -1
    fun line(label: String, c: Long) { if (c != 0L) add(SumLine(label, c, c > 0 && isNotEmpty())) }
    val mine = "$a paid for $b" to dir * sum.lentCents; val theirs = "$b paid for $a" to -dir * sum.borrowedCents
    (if (ask) listOf(mine, theirs) else listOf(theirs, mine)).forEach { (l, c) -> line(l, c) }
    // Paid by whoever owes now: it comes off. Paid the other way: it adds to what is owed.
    val paid = -dir * sum.settledCents
    line(if (paid < 0) "Already settled" else if (ask) "$a already paid $b" else "$b already paid $a", paid)
    line("Evened out with the group", dir * sum.evenedCents)
    val balance = dir * sum.balanceCents
    if (balance > 0 && balance != cents) add(SumLine(if (ask) "$b owes in all" else "$a owes $b in all", balance))
    add(SumLine(if (ask) "$b pays $a" else "$a sent $b", cents, total = true))
}
fun countExpenses(n: Int) = "$n expense${if (n == 1) "" else "s"}"

/** What a UPI app reads from the code on the card. Never opened as a link: payment apps refuse links that pay a person. */
fun upiCode(upi: String, name: String, cents: Long): String {
    fun q(s: String) = s.toByteArray().joinToString("") { b -> val c = b.toInt().toChar(); if (c in 'a'..'z' || c in 'A'..'Z' || c in '0'..'9' || c in "*-._@") "$c" else "%%%02X".format(b) }
    return "upi://pay?pa=${q(upi)}&pn=${q(name.take(40))}&am=${cents / 100}.${"${cents % 100}".padStart(2, '0')}&cu=INR&tn=SplitEco"
}
fun isUpi(s: String) = Regex("[a-zA-Z0-9.\\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}").matches(s)

/** The words that go with the picture, before the link. */
fun shareWords(kind: RequestKind, amount: String, to: String) =
    if (kind == RequestKind.Ask) "Hi ${firstName(to)}, this is $amount between us. The details are here:" else "Hi ${firstName(to)}, I’ve sent you $amount. Can you confirm it here?"
/** Cents from what somebody typed ("1,200.50"), or null when it isn't an amount. */
fun typedAmount(text: String): Long? {
    val m = Regex("(\\d{1,9})(?:\\.(\\d{0,2}))?").matchEntire(text.replace(Regex("[,\\s₹]"), "")) ?: return null
    return (m.groupValues[1].toLong() * 100 + m.groupValues[2].padEnd(2, '0').toLong()).takeIf { it > 0 }
}

// The picture

/** What the picture shows. No code and no ID on it without [upi]. */
data class CardWords(val kind: RequestKind, val cents: Long, val sum: PairSum, val from: String, val to: String, val upi: String?, val at: LocalDateTime)
/** One thing to paint, in pixels. */
sealed interface CardPart {
    data class Words(val text: String, val x: Float, val y: Float, val size: Float, val weight: Int, val color: Long, val right: Boolean = false) : CardPart
    data class Block(val x: Float, val y: Float, val w: Float, val h: Float, val radius: Float, val color: Long) : CardPart
    data class Coin(val x: Float, val y: Float, val size: Float) : CardPart
    data class Code(val x: Float, val y: Float, val size: Float, val text: String) : CardPart
}
class CardLayout(val height: Int, val parts: List<CardPart>)

const val CARD_WIDTH = 1080
private const val PAD = 72f
private const val INK = 0xFF14161A
private const val MUTED = 0xFF5B6270

/** Always light and 1080 pixels wide, so it reads the same in any chat (payment-card.ts). It only measures text, so it can be tested without a screen. */
fun layoutCard(c: CardWords, measure: (text: String, size: Float, weight: Int) -> Float): CardLayout {
    val parts = mutableListOf<CardPart>(); val inner = CARD_WIDTH - PAD * 2; val right = CARD_WIDTH - PAD; val a = firstName(c.from); val b = firstName(c.to)
    fun text(t: String, x: Float, y: Float, size: Float, weight: Int, color: Long = INK, end: Boolean = false) { parts += CardPart.Words(t, x, y, size, weight, color, end) }
    fun fit(t: String, max: Float, size: Float, weight: Int): String {
        if (measure(t, size, weight) <= max) return t
        var n = t.codePointCount(0, t.length)
        fun cut() = t.substring(0, t.offsetByCodePoints(0, n)).trimEnd() + "…"
        while (n > 1 && measure(cut(), size, weight) > max) n--
        return cut()
    }
    // [y] is the baseline of what comes next.
    parts += CardPart.Coin(PAD, PAD, 64f); text("SplitEco", PAD + 84, PAD + 45, 38f, 700)
    var y = PAD + 64 + 92
    text(fit(if (c.kind == RequestKind.Ask) "$b owes $a" else "$a sent $b", inner, 46f, 600), PAD, y, 46f, 600, MUTED)
    // An amount gets smaller rather than lose a digit.
    val amount = c.cents.money(c.sum.currency); var size = 132f; while (size > 40 && measure(amount, size, 700) > inner) size -= 4
    y += size + 4; text(amount, PAD, y, size, 700)
    y += 72; text(fit("${countExpenses(c.sum.expenseCount)}, ${c.sum.expenseTotalCents.money(c.sum.currency)} in all", inner, 38f, 400), PAD, y, 38f, 400, MUTED)
    val places = (c.sum.groups + if (c.sum.withoutGroup) listOf("No group") else emptyList()).joinToString(", ")
    if (places.isNotEmpty()) { y += 52; text(fit(places, inner, 38f, 400), PAD, y, 38f, 400, MUTED) }
    y += 56
    sumLines(c.kind, c.cents, c.sum, c.from, c.to).forEach { l ->
        if (l.total) { parts += CardPart.Block(PAD, y + 24, inner, 3f, 0f, 0xFFE3E6EB); y += 38 }
        y += 58; val weight = if (l.total) 700 else 400; val value = l.value(c.sum.currency)
        text(value, right, y, 42f, weight, end = true); text(fit(l.label, inner - measure(value, 42f, weight) - 32, 42f, weight), PAD, y, 42f, weight)
    }
    if (c.kind == RequestKind.Ask && c.upi != null && c.sum.currency == "INR") {
        y += 64; val code = 340f; val x = PAD + 32 + code + 40; val w = right - 32 - x
        // An ID has to be read and typed, so it wraps instead of being cut.
        val lines = mutableListOf(""); c.upi.forEach { ch -> if (measure(lines.last() + ch, 42f, 700) > w) lines += "$ch" else lines[lines.lastIndex] += "$ch" }
        val h = maxOf(code + 64, 262f + 50 * (lines.size - 1) + 40)
        parts += CardPart.Block(PAD, y, inner, h, 40f, 0xFFF4F5F7); parts += CardPart.Block(PAD + 32, y + 32, code, code, 24f, 0xFFFFFFFF)
        parts += CardPart.Code(PAD + 52, y + 52, code - 40, upiCode(c.upi, c.from, c.cents))
        text("Scan with any UPI app,", x, y + 150, 38f, 400, MUTED); text("or pay to", x, y + 200, 38f, 400, MUTED)
        lines.forEachIndexed { i, l -> text(l, x, y + 262 + 50 * i, 42f, 700) }
        y += h
    }
    y += 76; text(c.at.format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)), PAD, y, 34f, 400, MUTED)
    return CardLayout((y + PAD - 12).toInt(), parts)
}
/** The squares of a code to scan, row by row. */
fun codeSquares(text: String): List<BooleanArray> = Encoder.encode(text, ErrorCorrectionLevel.M).matrix.let { m -> List(m.height) { r -> BooleanArray(m.width) { m.get(it, r).toInt() == 1 } } }

// Remind everyone

/** Someone who owes you in a group. */
data class Ower(
    val id: String, val name: String,
    /** What they owe you in this group: the largest first, one for each currency. */
    val owes: List<Money>,
    /** Has an account, so a reminder reaches them in SplitEco. */
    val joined: Boolean,
    /** What a card would ask for. It shows everything between the two of you, so it is null when your other groups cancel this out. */
    val ask: Money?,
)
/** Only people who pay you in the group's payments, so it always agrees with its Balances. Second: the names of those you pay instead. */
fun owers(transfers: List<Transfer>, me: String, name: (String) -> String, overall: (String) -> List<Money>?): Pair<List<Ower>, List<String>> {
    val live = transfers.filter { it.amountCents > 0 }; val by = live.filter { it.toUserId == me }.groupBy { it.fromUserId }
    val all = by.map { (id, l) ->
        val owes = l.groupBy { it.currency }.map { (c, x) -> Money(c, x.sumOf { it.amountCents }) }.sortedByDescending { it.amountCents }; val total = overall(id)
        Ower(id, name(id), owes, !id.startsWith("frn_"), if (total == null) owes.first() else owes.firstOrNull { m -> total.any { it.currency == m.currency && it.amountCents > 0 } })
    }
    // People a tap reaches come first, then the ones you send a card to.
    return all.sortedWith(compareByDescending<Ower> { it.joined }.thenBy(Collator.getInstance()) { it.name }) to
        live.filter { it.fromUserId == me && it.toUserId !in by }.map { it.toUserId }.distinct().map(name)
}
/** "Asha", "Asha and Ben", "Asha, Ben and Meera", "Asha, Ben and 3 others". */
fun nameList(names: List<String>) = if (names.size <= 3) andList(names) else "${names.take(2).joinToString(", ")} and ${names.size - 2} others"

// The server's side

@Serializable private data class RequestsR(val requests: List<PaymentRequest>)
@Serializable private data class RequestR(val request: PaymentRequest)
@Serializable private data class SumsR(val sums: List<PairSum>)
@Serializable private data class PaidR(val settlement: Settlement? = null)
private const val REQUESTS = "/splits/payment-requests"

private fun Store.put(r: PaymentRequest) { requests = requests.filter { it.id != r.id } + r }
private fun Store.drop(r: PaymentRequest) { requests = requests.filter { it.id != r.id } }
suspend fun Store.fetchRequests() { requests = api.get<RequestsR>(REQUESTS).requests }
/** One for each currency that isn't settled. */
suspend fun Store.pairSums(person: String) = api.get<SumsR>("$REQUESTS/sums", mapOf("person" to person)).sums
/** Safe to repeat: the server keeps one open request for a person and currency, and changes its amount. */
suspend fun Store.askToPay(person: String, m: Money) = api.send<RequestR>("POST", REQUESTS, buildJsonObject { put("personUserId", person); put("currency", m.currency); put("amountCents", m.amountCents) }).request.also { put(it) }
suspend fun Store.stopLink(r: PaymentRequest) { api.run("DELETE", "$REQUESTS/${r.id}"); drop(r) }
/** "Yes, it came": what it recorded, or null when it had been settled another way. */
suspend fun Store.confirm(r: PaymentRequest): Settlement? { val done = api.send<PaidR>("POST", "$REQUESTS/${r.id}/confirm", buildJsonObject { }).settlement; drop(r); refresh(); return done }
suspend fun Store.notYet(r: PaymentRequest) { put(api.send<RequestR>("POST", "$REQUESTS/${r.id}/not-yet", buildJsonObject { }).request) }

/** Who owes you in a group, and who you owe there. */
fun Store.owers(group: String) = owers(data.ledgers[group]?.transfers.orEmpty(), myId, ::name) { id -> people.firstOrNull { it.userId == id }?.netBalances }
enum class Reminded { Sent, Already, Off, Failed }
suspend fun Store.remind(o: Ower, group: String): Reminded = try {
    // One reminder an hour, so the other currencies go in the same one.
    val rest = o.owes.drop(1).map { it.amountCents.moneyExact(it.currency) }
    if (remind(o.id, o.owes.first(), group, if (rest.isEmpty()) null else "Also ${andList(rest)}")) Reminded.Sent else Reminded.Off
} catch (e: CancellationException) { throw e } catch (e: Exception) { if (e.message.orEmpty().contains("last hour", true)) Reminded.Already else Reminded.Failed }
