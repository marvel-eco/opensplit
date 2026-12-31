package eco.marvel.spliteco.core

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.temporal.TemporalAdjusters
import java.util.TimeZone
import kotlin.math.roundToLong
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// What Insights shows (lib/insights.ts, lib/insights-source.ts). The server adds it up; until it has answered, or when it can't, the same sums are
// made here from the expenses on this phone.

/** What the page is narrowed to. [whole] counts whole bills instead of your share. */
data class Filters(val group: String? = null, val person: String? = null, val category: Category? = null, val whole: Boolean = false) { val any get() = this != Filters() }
data class Question(val range: SpendRange, val currency: String, val personal: Boolean = true, val by: Filters = Filters()) {
    /** As the server takes it. One group is asked for as it is, Personal or not. */
    fun params() = buildMap {
        put("range", range.label); put("currency", currency); put("tz", "${TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60000}"); put("personal", if (personal || by.group != null) "1" else "0")
        by.group?.let { put("group", it) }; by.category?.let { put("category", it.id) }; by.person?.let { put("person", it) }; put("basis", if (by.whole) "total" else "share"); put("totals", "groups,people")
    }
    /** The expenses behind the figures, the largest first, in all of the range or in [days] of it. */
    fun list(days: Span, limit: Int) = buildMap {
        put("currency", currency); put("limit", "$limit"); put("sort", if (by.whole) "amount" else "share"); if (!by.whole) put("mine", "1"); if (!personal && by.group == null) put("personal", "0")
        by.group?.let { put("group", it) }; by.category?.let { put("category", it.id) }; by.person?.let { put("person", it) }; days.from?.let { put("from", it) }; days.to?.let { put("to", it) }
    }
}
/** Days as yyyy-mm-dd, both included; null is no bound. */
@Serializable data class Span(@SerialName("start") val from: String? = null, @SerialName("end") val to: String? = null) { operator fun contains(day: String) = (from == null || day >= from) && (to == null || day <= to) }
data class Tally(val cents: Long, val count: Int)
/** An expense that counts, and how much of it does. */
data class Counted(val e: Expense, val cents: Long) { val day = e.expenseDate.take(10) }
data class Before(val from: String, val to: String, val cents: Long)
data class Figures(
    val span: Span, /** In this currency, whatever the range and filters. */ val allCount: Int, val total: Long, val count: Int, val firstDay: String?,
    /** Not narrowed by its own filter, like [groups] and [people]: it is what you choose from. */ val categories: List<Pair<Category, Tally>>, val days: Map<String, Tally>, val before: Before?,
    /** Null is no group. */ val groups: List<Pair<String?, Tally>>, /** An expense counts once for each person in it. */ val people: List<Pair<String, Tally>>, val rows: List<Counted> = emptyList(),
)

/** In your Personal group, or in no group with nobody else on it. */
fun Expense.isPersonal(me: String, personal: String?) = if (groupId != null) groupId == personal else shares.all { it.userId == me } && payers.all { it.userId == me }
/** The others in it: they owe a part or paid one. */
fun Expense.peopleIn(me: String) = (shares.filter { it.owedCents > 0 }.map { it.userId } + payers.filter { it.paidCents > 0 }.map { it.userId }).distinct() - me
fun Expense.counts(me: String, whole: Boolean) = if (whole) amountCents else shares.firstOrNull { it.userId == me }?.owedCents ?: 0
/** Most used first. */
fun currencies(expenses: List<Expense>, me: String, whole: Boolean) = expenses.filter { it.deletedAt == null && it.counts(me, whole) > 0 }.groupingBy { it.currency }.eachCount().entries.sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key }).map { it.key }

/** 1M is the last 30 days; the others are calendar months ending with this one. */
fun SpendRange.span(today: LocalDate) = when (this) { SpendRange.All -> Span(null, null); SpendRange.M1 -> Span("${today.minusDays(29)}", "$today"); else -> Span("${YearMonth.from(today).minusMonths(months - 1L).atDay(1)}", "$today") }
private val SpendRange.months get() = when (this) { SpendRange.M3 -> 3; SpendRange.M6 -> 6; else -> 12 }
/** What a range is compared with: as many days or months before it, up to the same day of the month. */
fun SpendRange.before(today: LocalDate): Pair<LocalDate, LocalDate>? {
    if (this == SpendRange.All) return null
    if (this == SpendRange.M1) return today.minusDays(59) to today.minusDays(30)
    val month = YearMonth.from(today); val back = month.minusMonths(months.toLong())
    return month.minusMonths(2L * months - 1).atDay(1) to if (today.dayOfMonth == month.lengthOfMonth()) back.atEndOfMonth() else back.atDay(minOf(today.dayOfMonth, back.lengthOfMonth()))
}
fun SpendRange.beforeWords(b: Before, today: LocalDate = LocalDate.now()): String {
    if (this == SpendRange.M1) return "the 30 days before"
    val from = LocalDate.parse(b.from); val to = LocalDate.parse(b.to); fun day(d: LocalDate, year: Boolean) = d.format(DateTimeFormatter.ofPattern(if (year) "d MMM yyyy" else "d MMM"))
    return "${day(from, from.year != to.year)} – ${day(to, to.year != today.year)}"
}

/** [loadedFrom]: the oldest day on this phone when its list was cut short; a period that starts before it isn't compared with. */
fun figures(expenses: List<Expense>, me: String, q: Question, personal: String?, loadedFrom: String? = null, today: LocalDate = LocalDate.now()): Figures {
    val by = q.by; val all = expenses.filter { it.deletedAt == null && it.currency == q.currency && (q.personal || by.group != null || !it.isPersonal(me, personal)) }.map { Counted(it, it.counts(me, by.whole)) }.filter { it.cents > 0 }
    fun List<Counted>.person() = if (by.person == null) this else filter { by.person in it.e.peopleIn(me) }
    fun List<Counted>.category() = if (by.category == null) this else filter { it.e.category == by.category }
    val inGroup = if (by.group == null) all else all.filter { if (by.group == personal) it.e.isPersonal(me, personal) else it.e.groupId == by.group }
    val span = q.range.span(today); val grouped = inGroup.person(); val filtered = grouped.category(); val rows = filtered.filter { it.day in span }
    val b = q.range.before(today)?.let { (f, t) -> Span("$f", "$t") }?.takeIf { w -> (loadedFrom == null || loadedFrom < w.from!!) && filtered.any { it.day <= w.to!! } }
    return Figures(span, all.size, rows.sumOf { it.cents }, rows.size, rows.minOfOrNull { it.day }, grouped.filter { it.day in span }.addUp({ it.id }) { listOf(it.e.category) }, rows.groupBy { it.day }.mapValues { (_, l) -> l.tally() },
        b?.let { w -> Before(w.from!!, w.to!!, filtered.filter { it.day in w }.sumOf { it.cents }) }, all.person().category().filter { it.day in span }.addUp({ it.orEmpty() }) { listOf(if (it.e.isPersonal(me, personal)) personal else it.e.groupId) },
        inGroup.category().filter { it.day in span }.addUp({ it }) { it.e.peopleIn(me) }, rows.sortedWith(compareByDescending<Counted> { it.cents }.thenByDescending { it.day }.thenByDescending { it.e.createdAt }))
}
private fun List<Counted>.tally() = Tally(sumOf { it.cents }, size)
private fun <K> List<Counted>.addUp(name: (K) -> String, keys: (Counted) -> List<K>): List<Pair<K, Tally>> = flatMap { r -> keys(r).map { it to r } }.groupBy({ it.first }, { it.second }).map { (k, l) -> k to l.tally() }
    .sortedWith(compareByDescending<Pair<K, Tally>> { it.second.cents }.thenByDescending { it.second.count }.thenBy { name(it.first) })

/** The server's figures, or null when it left out what was asked: an older one ignores what it doesn't know. */
fun Insights.figures(q: Question): Figures? {
    val by = q.by
    if (groupId != by.group || category != by.category || personId != by.person || (basis == "total") != by.whole || groups == null || people == null) return null
    return Figures(window, allCount, totalCents, count, firstDay, categories.map { it.category to Tally(it.cents, it.count) }, days.associate { it.day to Tally(it.cents, it.count) }, previous?.let { Before(it.start, it.end, it.totalCents) },
        groups.map { it.groupId to Tally(it.cents, it.count) }, people.map { it.userId to Tally(it.cents, it.count) })
}

/** A week, Monday first, or a month, cut to the days the range covers. */
data class SpendColumn(val from: String, val to: String, val cents: Long, val count: Int)
val SpendRange.byWeek get() = this == SpendRange.M1 || this == SpendRange.M3
/** Oldest first, with nothing skipped in between; five years of months at most. All also takes in expenses dated up to a year ahead. */
fun spendColumns(f: Figures, week: Boolean, today: LocalDate = LocalDate.now()): List<SpendColumn> {
    val days = f.days.keys.sorted(); if (days.isEmpty()) return emptyList()
    val start = LocalDate.parse(f.span.from ?: days[0]); var to = LocalDate.parse(f.span.to ?: maxOf("$today", days.lastOrNull { it <= "${today.plusYears(1)}" } ?: "$today")); val out = ArrayDeque<SpendColumn>()
    while (to >= start && out.size < 60) {
        val first = if (week) to.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)) else to.withDayOfMonth(1); val span = Span("${maxOf(first, start)}", "$to"); val inside = f.days.filterKeys { it in span }.values
        out.addFirst(SpendColumn(span.from!!, span.to!!, inside.sumOf { it.cents }, inside.sumOf { it.count })); to = first.minusDays(1)
    }
    return out.toList()
}
/** A day, for a range that has ended or not: All counts from the first expense. */
fun Figures.perDay(today: LocalDate = LocalDate.now()): Long { val from = LocalDate.parse(span.from ?: firstDay ?: return total); val n = java.time.temporal.ChronoUnit.DAYS.between(from, span.to?.let(LocalDate::parse) ?: today) + 1; return (total.toDouble() / maxOf(1, n)).roundToLong() }
/** A sliver reads "<1%", never "0%". */
fun percent(part: Long, whole: Long): String { val p = if (whole > 0) (part * 100.0 / whole).roundToLong() else 0; return if (part > 0 && p == 0L) "<1%" else "$p%" }
/** After the finger lets go: a flick decides, otherwise whether it is past half way. Speeds in dp a second. */
fun opensAfter(at: Float, width: Float, speed: Float) = if (kotlin.math.abs(speed) > 350) speed > 0 else at > width / 2
