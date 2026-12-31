package eco.marvel.spliteco.core

import java.text.NumberFormat
import java.util.UUID
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.roundToLong

/**
 * Sums in the amount field, as lib/amount-expr.ts has them: × and ÷ bind
 * tighter than + and −, and a trailing operator is ignored while you type.
 */
object Amount {
    const val OPS = "+−×÷"

    fun press(key: String, text: String): String {
        if (key == "⌫") return text.dropLast(1)
        val c = key[0]
        if (c in OPS) return when {
            text.isEmpty() -> ""
            text.last() in OPS -> text.dropLast(1) + key
            else -> text + key
        }
        val tail = text.takeLastWhile { it !in OPS }
        return when {
            c == '.' -> if ('.' in tail) text else text + if (tail.isEmpty()) "0." else "."
            '.' in tail && tail.substringAfter('.').length >= 2 -> text
            tail == "0" -> text.dropLast(1) + key
            tail.count(Char::isDigit) >= 9 -> text
            else -> text + key
        }
    }

    fun cents(text: String): Long {
        val s = text.trimEnd(*OPS.toCharArray())
        if (s.isEmpty()) return 0
        val nums = s.split(*OPS.toCharArray()).map { it.toDoubleOrNull() ?: return 0 }
        val ops = s.filter { it in OPS }
        val terms = mutableListOf(nums[0]); val signs = mutableListOf(1)
        ops.forEachIndexed { i, op ->
            val n = nums[i + 1]
            when (op) {
                '×' -> terms[terms.lastIndex] *= n
                '÷' -> { if (n == 0.0) return 0; terms[terms.lastIndex] /= n }
                else -> { signs += if (op == '+') 1 else -1; terms += n }
            }
        }
        val c = terms.indices.sumOf { terms[it] * signs[it] } * 100
        return if (c.isFinite() && c > 0 && c < 1e12) c.roundToLong() else 0
    }

    fun isSum(text: String) = text.any { it in OPS }

    /** "7200.5" → "7,200.5": grouped as you type, sums kept as typed. */
    fun pretty(text: String): String = Regex("[0-9.]+|[$OPS]").findAll(text).joinToString("") { m ->
        val t = m.value
        if (t[0] in OPS) " $t " else {
            val whole = NumberFormat.getIntegerInstance().format(t.substringBefore('.').toLongOrNull() ?: 0)
            if ('.' in t) whole + "." + t.substringAfter('.') else whole
        }
    }

    /** Cents back to what you would have typed. */
    fun text(cents: Long) = if (cents % 100 == 0L) "${cents / 100}" else "${cents / 100}.${(cents % 100).toString().padStart(2, '0')}"
}

/** The six ways to split. The ids are the draft's `uiMethod` on the server. */
@Serializable enum class SplitMode {
    @SerialName("equal") Equal, @SerialName("exact") Exact, @SerialName("percentage") Percentage, @SerialName("shares") Shares, @SerialName("adjust") Adjust, @SerialName("items") Items;
    val id get() = name.lowercase()
    /** What the server stores: extras and items are settled into exact amounts first, as the website does. */
    val method get() = when (this) { Equal -> SplitMethod.Equal; Percentage -> SplitMethod.Percentage; Shares -> SplitMethod.Shares; else -> SplitMethod.Exact }
}

/** One line of a bill, and who had how much of it (lib/itemized.ts). */
/** A portion is 1000, a per cent 100, an amount its cents. Amounts and per cents come off the top; portions share what is left. */
@Serializable data class ItemShare(val mode: String = "portion", val value: Long = 1000) {
    /** Measured another way: portions start again at 1, the others from what they pay now. */
    fun measured(m: String, now: Long, total: Long) = when (m) {
        "pct" -> ItemShare(m, if (total > 0) ((now * 100.0 / total).roundToLong() * 100).coerceAtMost(10000) else 0)
        "exact" -> ItemShare(m, now)
        else -> ItemShare()
    }
    /** The number as you would type it, and back. */
    val typed get() = if (mode == "exact") Amount.text(value) else Division.plain(value / if (mode == "pct") 100.0 else 1000.0)
    fun set(n: Double, total: Long): ItemShare { val v = if (n.isFinite()) n.coerceAtLeast(0.0) else 0.0
        return when (mode) { "pct" -> copy(value = (v.coerceAtMost(100.0) * 100).roundToLong()); "exact" -> copy(value = (v.coerceAtMost(1e9) * 100).roundToLong().coerceAtMost(total)); else -> ItemShare(value = (v.coerceAtMost(99.0) * 1000).roundToLong()) }
    }
    /** Half portions, and never down to nothing: that is what tapping the face is for. */
    fun step(by: Double, total: Long): ItemShare { val now = value / if (mode == "portion") 1000.0 else 100.0
        return set(if (mode == "portion") (now + by / 2).coerceAtLeast(0.5) else now + by * if (mode == "pct") 5 else 10, total)
    }
}
@Serializable data class BillItem(
    val key: String = UUID.randomUUID().toString(), val name: String = "", val qtyText: String = "1", val unitText: String = "", val totalText: String = "",
    val shares: Map<String, ItemShare> = emptyMap(),
) {
    val uneven get() = shares.values.toSet().size > 1 || shares.values.any { it.mode != "portion" }
    val total: Long? get() {
        typedCents(totalText)?.let { return it }
        val unit = typedCents(unitText) ?: return null
        val qty = qtyText.trim().ifEmpty { "1" }.toDoubleOrNull()?.takeIf { it > 0 } ?: return null
        return (unit * qty).roundToLong()
    }
    /** Each person's part, and what is still not assigned (negative when it is too much). */
    fun amounts(order: List<String>): Pair<List<Pair<String, Long>>, Long> {
        val total = total ?: return emptyList<Pair<String, Long>>() to 0L
        val out = mutableListOf<Pair<String, Long>>(); var fixed = 0L; val portions = mutableListOf<Pair<String, Double>>()
        for (who in ordered(shares.keys, order)) {
            val s = shares.getValue(who)
            when (s.mode) {
                "exact" -> { out += who to s.value; fixed += s.value }
                "pct" -> { val v = (total * s.value / 10000.0).roundToLong(); out += who to v; fixed += v }
                else -> portions += who to s.value.toDouble()
            }
        }
        val rest = total - fixed
        if (portions.isEmpty() || rest <= 0) return out + portions.map { it.first to 0L } to rest
        return out + portions.map { it.first }.zip(allocate(rest, portions.map { it.second })) to 0L
    }
}
private fun typedCents(text: String): Long? = text.trim().replace(",", "").ifEmpty { null }?.toDoubleOrNull()?.takeIf { it >= 0 && it.isFinite() }?.let { (it * 100).roundToLong() }
private fun ordered(ids: Collection<String>, order: List<String>) = ids.sortedWith(compareBy({ order.indexOf(it).let { i -> if (i < 0) Int.MAX_VALUE else i } }, { it }))

/** Tax, service or a discount, spread by what each person had. */
@Serializable data class BillAdjustment(val key: String = UUID.randomUUID().toString(), val kind: String = "tax", val label: String = "Tax", val mode: String = "amount", val valueText: String = "") {
    fun cents(subtotal: Long): Long {
        val n = valueText.trim().toDoubleOrNull()?.takeIf { it >= 0 && it.isFinite() } ?: return 0
        val c = if (mode == "pct") (subtotal * n / 100).roundToLong() else (n * 100).roundToLong()
        return if (kind == "discount") -c else c
    }
}

/**
 * Splits a total by weights so the parts add up exactly: whole units first,
 * then one more to the largest remainders, earlier entries winning ties.
 */
fun allocate(total: Long, weights: List<Double>): List<Long> {
    val sum = weights.sum()
    if (sum <= 0 || total == 0L) return weights.map { 0L }
    val raw = weights.map { total * it / sum }
    val out = raw.map { floor(it).toLong() }.toMutableList()
    val order = raw.indices.sortedWith(compareByDescending<Int> { raw[it] - floor(raw[it]) }.thenBy { it })
    repeat((total - out.sum()).coerceAtLeast(0).toInt()) { out[order[it % order.size]]++ }
    return out
}

data class Itemized(val owed: Map<String, Long>, val subtotal: Long, val total: Long, val problems: Int)
fun itemize(items: List<BillItem>, adjustments: List<BillAdjustment>, order: List<String>): Itemized {
    // The order people first appear in decides who gets a spare cent, as on the website.
    val owed = LinkedHashMap<String, Long>(); var subtotal = 0L; var problems = 0
    for (i in items) {
        val (parts, gap) = i.amounts(order)
        if (i.total == null || i.shares.isEmpty() || gap != 0L) problems++
        subtotal += i.total ?: 0
        for ((who, c) in parts) owed.merge(who, c, Long::plus)
    }
    val extra = adjustments.sumOf { it.cents(subtotal) }
    if (extra != 0L && owed.isNotEmpty()) {
        val who = owed.keys.toList()
        who.zip(allocate(abs(extra), who.map { owed.getValue(it).toDouble() })).forEach { (w, c) -> owed.merge(w, if (extra < 0) -c else c, Long::plus) }
    }
    return Itemized(owed, subtotal, subtotal + extra, problems)
}

/** An unfinished split as it is kept on the server, the same shape the website saves. */
@Serializable data class DraftState(
    val uiMethod: SplitMode = SplitMode.Equal, val selectedIds: List<String> = emptyList(), val exactMap: Map<String, String> = emptyMap(), val pctMap: Map<String, String> = emptyMap(),
    val sharesMap: Map<String, String> = emptyMap(), val adjMap: Map<String, String> = emptyMap(), val billItems: List<BillItem> = emptyList(), val billAdjs: List<BillAdjustment> = emptyList(),
)

/**
 * How an amount is divided while you edit it. The server does the final sum;
 * this one shows the parts and says when a split doesn't add up.
 */
data class Division(
    val mode: SplitMode = SplitMode.Equal,
    /** Everyone who could be in it, in order. */
    val people: List<String> = emptyList(),
    val included: Set<String> = people.toSet(),
    /** What was typed or stepped to. Anyone left out follows an even split. */
    val exact: Map<String, String> = emptyMap(), val percent: Map<String, String> = emptyMap(), val shares: Map<String, String> = emptyMap(), val extra: Map<String, String> = emptyMap(),
    val items: List<BillItem> = emptyList(), val adjustments: List<BillAdjustment> = emptyList(),
) {
    val active get() = people.filter { it in included }

    /** What a stepper shows for someone, in the mode's own unit (cents, per cent or shares). */
    fun value(id: String, total: Long): Double = when (mode) {
        SplitMode.Exact -> exact[id]?.let { Amount.cents(it).toDouble() } ?: (even(total)[id] ?: 0).toDouble()
        SplitMode.Percentage -> percent[id]?.let { it.toDoubleOrNull() ?: 0.0 } ?: ((even(10000)[id] ?: 0) / 100.0)
        SplitMode.Shares -> shares[id]?.let { it.toDoubleOrNull() ?: 1.0 } ?: 1.0
        SplitMode.Adjust -> extra[id]?.let { Amount.cents(it).toDouble() } ?: 0.0
        else -> 0.0
    }
    fun set(id: String, to: Double): Division { val v = to.coerceAtLeast(0.0); return when (mode) {
        SplitMode.Exact -> copy(exact = exact + (id to Amount.text(v.roundToLong())))
        SplitMode.Percentage -> copy(percent = percent + (id to plain(v.coerceAtMost(100.0))))
        SplitMode.Shares -> copy(shares = shares + (id to plain(v.coerceAtMost(99.0))))
        SplitMode.Adjust -> copy(extra = extra + (id to Amount.text(v.roundToLong())))
        else -> this
    } }

    /** The server's rule for an equal split: the spare cents go to the first ids in order. */
    private fun even(total: Long) = by(total) { 1.0 }
    private fun by(total: Long, weight: (String) -> Double): Map<String, Long> { val ids = active.sorted(); return ids.zip(allocate(total, ids.map(weight))).toMap() }

    /** Each person's part, in cents. */
    fun parts(total: Long): Map<String, Long> = when (mode) {
        SplitMode.Equal -> even(total)
        SplitMode.Exact -> active.associateWith { value(it, total).toLong() }
        SplitMode.Percentage -> {
            // Until it reaches 100%, everyone's own percentage is shown as it is.
            val w = active.associateWith { (value(it, total) * 100).roundToLong() }
            if (w.values.sum() == 10000L) by(total) { w.getValue(it).toDouble() } else w.mapValues { (total * it.value / 10000.0).roundToLong() }
        }
        SplitMode.Shares -> by(total) { (value(it, total) * 1000).roundToLong().toDouble() }
        SplitMode.Adjust -> {
            val extras = active.map { value(it, total).toLong() }; val sum = extras.sum()
            if (sum > total) active.zip(extras).toMap()
            else { val base = allocate(total - sum, active.map { 1.0 }); active.indices.associate { active[it] to base[it] + extras[it] } }
        }
        SplitMode.Items -> itemize(items, adjustments, people).owed
    }

    /** Null when it adds up; otherwise what is left to do, in words. */
    fun problem(total: Long, currency: String): String? {
        fun gap(d: Long) = if (d == 0L) null else if (d > 0) "${d.moneyExact(currency)} left to split" else "${d.moneyExact(currency)} too much"
        if (mode == SplitMode.Items) {
            if (items.isEmpty()) return "Add the items first"
            val r = itemize(items, adjustments, people)
            if (r.problems > 0) return "${r.problems} ${if (r.problems == 1) "item isn't" else "items aren't"} finished"
            return gap(total - r.total)
        }
        if (active.isEmpty()) return "Pick at least one person"
        return when (mode) {
            SplitMode.Exact -> gap(total - parts(total).values.sum())
            SplitMode.Percentage -> { val d = 10000 - active.sumOf { (value(it, total) * 100).roundToLong() }; if (d == 0L) null else "${plain(abs(d) / 100.0)}% ${if (d > 0) "left to split" else "too much"}" }
            SplitMode.Shares -> if (active.any { value(it, total) > 0 }) null else "Give someone at least one share"
            SplitMode.Adjust -> if (active.sumOf { value(it, total).toLong() } > total) "Extras are more than the total" else null
            else -> null
        }
    }

    fun inputs(total: Long): List<Participant> { val parts = parts(total); return when (mode) {
        SplitMode.Equal -> active.map { Participant(it) }
        SplitMode.Percentage -> active.map { Participant(it, percentage = value(it, total)) }
        SplitMode.Shares -> active.filter { value(it, total) > 0 }.map { Participant(it, shares = value(it, total)) }
        SplitMode.Exact, SplitMode.Adjust -> active.map { Participant(it, exactCents = parts[it] ?: 0) }
        SplitMode.Items -> people.filter { (parts[it] ?: 0) > 0 }.map { Participant(it, exactCents = parts[it]) }
    } }

    val draft get() = DraftState(mode, active, exact, percent, shares, extra, items, adjustments)

    companion object {
        fun plain(v: Double): String { val r = (v * 100).roundToLong(); return if (r % 100 == 0L) "${r / 100}" else "${r / 100.0}" }
        /** The split an expense was saved with, ready to change. */
        fun of(e: Expense, group: List<String>): Division {
            val sharers = e.shares.map { it.userId }; val people = group + sharers.filter { it !in group }
            e.draftState?.let { d -> return Division(d.uiMethod, people, d.selectedIds.ifEmpty { sharers }.toSet(), d.exactMap, d.pctMap, d.sharesMap, d.adjMap, d.billItems, d.billAdjs) }
            val typed = e.shares.associate { it.userId to (it.shareInput ?: "") }
            val mode = when (e.splitMethod) { SplitMethod.Equal -> SplitMode.Equal; SplitMethod.Percentage -> SplitMode.Percentage; SplitMethod.Shares -> SplitMode.Shares; else -> SplitMode.Exact }
            return Division(mode, people, sharers.toSet(), if (mode == SplitMode.Exact) e.shares.associate { it.userId to Amount.text(it.owedCents) } else emptyMap(),
                if (mode == SplitMode.Percentage) typed else emptyMap(), if (mode == SplitMode.Shares) typed else emptyMap())
        }
    }
}

// Between two people (lib/balance-breakdown.ts)

/** What `debtor` owes `creditor` for this expense: each share is spread over the payers. */
private fun Expense.owes(debtor: String, creditor: String): Long {
    if (debtor == creditor) return 0
    val paid = payers.filter { it.paidCents > 0 }; val total = paid.sumOf { it.paidCents }
    if (total <= 0) return 0
    var owed = 0L
    for (s in shares) if (s.userId == debtor && s.owedCents > 0) {
        var left = s.owedCents
        paid.forEachIndexed { i, p ->
            val part = if (i == paid.lastIndex) left else (s.owedCents.toDouble() * p.paidCents / total).roundToLong()
            left -= part
            if (p.userId == creditor) owed += part
        }
    }
    return owed
}
/** What they owe you, less what you owe them. */
fun Expense.between(me: String, other: String) = owes(other, me) - owes(me, other)

/** "Asha", "Asha and Ben", "Asha and 2 others". */
fun withNames(names: List<String>) = when (names.size) { 0 -> ""; 1 -> names[0]; 2 -> "${names[0]} and ${names[1]}"; else -> "${names[0]} and ${names.size - 1} others" }

// A person's page (lib/person-page.ts)

/** They paid for it or have a share in it. */
fun Expense.has(id: String) = payers.any { it.userId == id } || shares.any { it.userId == id }
fun Settlement.isBetween(a: String, b: String) = (fromUserId == a && toUserId == b) || (fromUserId == b && toUserId == a)
/** What stands between two people from everything without a group, by currency. Positive: they owe you. */
fun withoutGroup(expenses: List<Expense>, payments: List<Settlement>, me: String, other: String): Map<String, Long> {
    val sums = mutableMapOf<String, Long>()
    for (e in expenses) if (e.groupId == null && !e.isOpen) sums[e.currency] = (sums[e.currency] ?: 0) + e.between(me, other)
    for (p in payments) if (p.groupId == null && p.isBetween(me, other)) sums[p.currency] = (sums[p.currency] ?: 0) + if (p.fromUserId == me) p.amountCents else -p.amountCents
    return sums.filterValues { it != 0L }
}

// Your spending (home-insights.tsx, lib/budgets.ts)

enum class SpendRange(val label: String) { M1("1M"), M3("3M"), M6("6M"), Y1("1Y"), All("All") }
data class SpendRow(val day: String, val cents: Long, val category: Category)
data class SpendPoint(val label: String, val cents: Long, val count: Int, val top: Category?)

/** Your share of each expense in one currency. */
fun spendRows(expenses: List<Expense>, me: String, currency: String) = expenses.mapNotNull { e ->
    val s = e.shares.firstOrNull { it.userId == me }
    if (e.currency != currency || s == null || s.owedCents <= 0) null else SpendRow(e.expenseDate.take(10), s.owedCents, e.category)
}
fun topCategory(rows: List<SpendRow>) = rows.groupBy { it.category }.mapValues { r -> r.value.sumOf { it.cents } }.entries.sortedWith(compareByDescending<Map.Entry<Category, Long>> { it.value }.thenBy { it.key.id }).firstOrNull()?.key

/** 1M is the last 30 days as a running total; longer ranges are calendar months. */
fun spendSeries(rows: List<SpendRow>, range: SpendRange, today: LocalDate = LocalDate.now()): List<SpendPoint> {
    fun point(label: String, inside: List<SpendRow>) = SpendPoint(label, inside.sumOf { it.cents }, inside.size, topCategory(inside))
    if (range == SpendRange.M1) {
        val days = (0L until 30).map { today.minusDays(29 - it) }; val first = "${days[0]}"
        return days.map { d -> val k = "$d"; point(d.format(DateTimeFormatter.ofPattern("d MMM")), rows.filter { it.day in first..k }) }
    }
    val month = YearMonth.from(today)
    val n = when (range) {
        SpendRange.M3 -> 3; SpendRange.M6 -> 6; SpendRange.Y1 -> 12
        else -> maxOf(2, ChronoUnit.MONTHS.between(rows.minOfOrNull { it.day }?.let { YearMonth.parse(it.take(7)) } ?: month, month).toInt() + 1)
    }
    return (0L until n).map { i ->
        val m = month.minusMonths(n - 1 - i)
        point(m.format(DateTimeFormatter.ofPattern(if (m.year == today.year) "MMMM" else "MMMM yyyy")), rows.filter { it.day.startsWith("$m") })
    }
}

data class BudgetUse(val spent: Long, val limit: Long, val fraction: Double, val over: Long, val projected: Long?)
/** One budget against this calendar month, up to today. */
fun budgetUse(rows: List<SpendRow>, category: String, limit: Long, now: LocalDate = LocalDate.now()): BudgetUse {
    val today = "$now"; val d = now.dayOfMonth
    val spent = rows.filter { (category == "all" || it.category.id == category) && it.day.startsWith(today.take(7)) && it.day <= today }.sumOf { it.cents }
    return BudgetUse(spent, limit, if (limit > 0) minOf(1.0, spent.toDouble() / limit) else 1.0, maxOf(0, spent - limit), if (d >= 3) (spent.toDouble() / d * now.lengthOfMonth()).roundToLong() else null)
}
/** "6,000.50" as cents, or null when it isn't a limit a budget takes. */
fun budgetLimit(text: String): Long? {
    val s = text.replace(Regex("[\\s,]"), "")
    if (!Regex("\\d+\\.?\\d{0,2}|\\.\\d{1,2}").matches(s)) return null
    val c = ((if (s.startsWith(".")) "0$s" else s).toDoubleOrNull() ?: return null) * 100
    return c.roundToLong().takeIf { it in 1..100_000_000_000 }
}

/** Expenses and payments in one history, so the numbers above it add up. */
sealed interface Entry {
    val id: String; val day: LocalDate; val made: String
    data class Spent(val e: Expense) : Entry { override val id get() = e.id; override val day get() = Day.date(e.expenseDate); override val made get() = e.createdAt }
    data class Paid(val s: Settlement) : Entry { override val id get() = s.id; override val day get() = Day.date(s.settledAt); override val made get() = s.settledAt }
    companion object {
        fun sorted(e: List<Expense>, s: List<Settlement>) = (e.map(::Spent) + s.map(::Paid)).sortedWith(compareByDescending<Entry> { it.day }.thenByDescending { it.made })
    }
}

private val words = listOf(
    Category.Groceries to listOf("grocer", "basket", "milk", "vegetable", "supermarket", "blinkit", "zepto"),
    Category.Transport to listOf("cab", "uber", "ola", "taxi", "fuel", "petrol", "diesel", "flight", "train", "bus", "metro", "parking", "toll", "scooter"),
    Category.Lodging to listOf("rent", "hotel", "villa", "airbnb", "hostel", "stay"),
    Category.Utilities to listOf("electric", "wifi", "broadband", "internet", "water bill", "gas", "phone bill", "maid"),
    Category.Entertainment to listOf("movie", "film", "ticket", "concert", "quiz", "game", "netflix", "trek"),
    Category.Food to listOf("dinner", "lunch", "breakfast", "brunch", "coffee", "pizza", "restaurant", "swiggy", "zomato", "drinks", "beer", "tea", "snack", "food"),
)
/** A guess from the words, only until you pick one yourself. */
fun guessCategory(text: String): Category? { val t = " " + text.lowercase(); return words.firstOrNull { (_, w) -> w.any { " $it" in t } }?.first }
