package eco.marvel.spliteco.core

/**
 * What one event's expenses add up to, in the currency most of them are in.
 * The same sums as `eventStats` in the web app's event-pages.tsx.
 */
class EventTotals(expenses: List<Expense>, me: String) {
    data class Person(val id: String, val paid: Long = 0, val share: Long = 0) { val net get() = paid - share }
    val currency: String?
    val total: Long
    val people: List<Person>
    /** Some expenses are in another currency, and aren't in the sums. */
    val mixed: Boolean

    init {
        val counts = expenses.groupingBy { it.currency }.eachCount()
        currency = counts.maxByOrNull { it.value }?.key; mixed = counts.size > 1
        val main = expenses.filter { it.currency == currency }
        total = main.sumOf { it.amountCents }
        val sums = linkedMapOf<String, Person>()
        fun add(id: String, paid: Long, share: Long) { val p = sums[id] ?: Person(id); sums[id] = p.copy(paid = p.paid + paid, share = p.share + share) }
        main.forEach { e -> e.payers.forEach { add(it.userId, it.paidCents, 0) }; e.shares.forEach { add(it.userId, 0, it.owedCents) } }
        people = sums.values.sortedWith(compareBy({ it.id != me }, { -it.net }, { it.id }))
    }
    fun person(id: String) = people.firstOrNull { it.id == id } ?: Person(id)
}

val GroupEvent.days get() = Day.label(Day.date(startDate)).let { if (endDate == null || endDate == startDate) it else "$it to ${Day.label(Day.date(endDate))}" }
fun GroupEvent.isPast(today: String) = (endDate ?: startDate) < today
val eventIcons = listOf("🎉", "🎂", "🍕", "🍻", "✈️", "🏖️", "🎄", "🪔", "🎬", "⚽", "🏕️", "💍")
