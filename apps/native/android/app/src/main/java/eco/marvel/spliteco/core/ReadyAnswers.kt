package eco.marvel.spliteco.core

import java.text.Collator
import java.text.Normalizer

// Who an expense is with (lib/ready-answers.ts). apps/native/shared/ready-answers.json holds the worked examples all three apps are held to.
// Nothing here picks for you.

/** Why something is suggested. `at` is when that split was added. */
sealed interface Why {
    data class Last(val at: String) : Why
    data class Before(val at: String) : Why
    data class People(val description: String, val at: String) : Why
    data class Usual(val category: Category) : Why
    data object Personal : Why
}
/** One whole choice: a group, some people without one, or Personal. */
sealed interface Answer {
    val why: Why
    data class In(val group: String, override val why: Why) : Answer
    data class With(val people: List<String>, override val why: Why) : Answer
    data object Personal : Answer { override val why = Why.Personal }
}

/** Groups you can split in: not Personal, not archived, and with somebody else in them. */
fun splitGroups(groups: List<Group>, me: String) = groups.filter { g -> g.type != GroupType.Personal && g.archivedAt == null && g.members.any { it.userId != me } }

/** Everyone else in an expense, whether they owe or paid, by id. */
fun Expense.others(me: String) = (shares.map { it.userId } + payers.map { it.userId }).distinct().filter { it != me }.sorted()

/**
 * Up to four, from the expenses you added yourself: the group you used last; the people you last split with outside a group;
 * the group you add this category to most, or else the one before the last; and Personal. One with nothing behind it is left out.
 */
fun readyAnswers(expenses: List<Expense>, groups: List<Group>, me: String, category: Category, known: (String) -> Boolean = { true }): List<Answer> {
    val open = splitGroups(groups, me).map { it.id }.toSet()
    // Newest first; two in the same moment keep one order.
    val mine = expenses.filter { it.createdBy == me && it.deletedAt == null }.sortedWith(compareByDescending<Expense> { it.createdAt }.thenByDescending { it.id })
    val grouped = mine.filter { it.groupId in open }; val out = mutableListOf<Answer>()

    val last = grouped.firstOrNull()
    if (last != null) out += Answer.In(last.groupId!!, Why.Last(last.createdAt))
    mine.firstOrNull { e -> e.groupId == null && e.others(me).let { it.isNotEmpty() && it.all(known) } }?.let { out += Answer.With(it.others(me), Why.People(it.description, it.createdAt)) }

    val rest = grouped.filter { it.groupId != last?.groupId }
    // "General" is what an expense is before anything says otherwise, so it says nothing about a group. Ties go to the group used more recently, which comes first.
    val usual = if (category == Category.General) null else rest.filter { it.category == category }.groupingBy { it.groupId!! }.eachCount().maxByOrNull { it.value }?.key
    if (usual != null) out += Answer.In(usual, Why.Usual(category)) else rest.firstOrNull()?.let { out += Answer.In(it.groupId!!, Why.Before(it.createdAt)) }
    return out + Answer.Personal
}

/** The groups all these people are in: a group of exactly them first, then the one used last, then the smallest, then by name. */
fun sharedGroups(people: List<String>, groups: List<Group>, expenses: List<Expense>, me: String): List<Group> {
    if (people.isEmpty()) return emptyList()
    val used = expenses.filter { it.groupId != null && it.createdBy == me && it.deletedAt == null }.groupBy { it.groupId }.mapValues { (_, l) -> l.maxOf { it.createdAt } }
    fun size(g: Group) = g.members.count { it.userId != me }
    return splitGroups(groups, me).filter { g -> people.all { p -> g.members.any { it.userId == p } } }
        .sortedWith(compareByDescending<Group> { size(it) == people.size }.thenByDescending { used[it.id] ?: "" }.thenBy { size(it) }.thenBy(Collator.getInstance()) { it.name }.thenBy { it.id })
}
/** Whom a group adds to the people already picked. */
fun Group.adds(people: List<String>, me: String) = members.map { it.userId }.filter { it != me && it !in people }

/** Up to [max] others who share the most groups with the picked people, with how many. */
fun oftenWith(people: List<String>, groups: List<Group>, me: String, max: Int): List<Pair<String, Int>> =
    splitGroups(groups, me).filter { g -> g.members.any { it.userId in people } }.flatMap { it.adds(people, me) }.groupingBy { it }.eachCount().toList()
        .sortedWith(compareByDescending<Pair<String, Int>> { it.second }.thenBy { it.first }).take(max)

private val marks = Regex("[\\u0300-\\u036f]"); private val between = Regex("[\\s\\-_.]+"); private val also = Regex("\\s*(?:,|&|\\+|\\band\\b)\\s*")
private fun plain(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(marks, "").lowercase().trim()
/** 0: starts with it, 1: a word in it does, 2: it is somewhere inside, null: no. */
private fun rank(name: String, q: String): Int? { val n = plain(name); return if (n.startsWith(q)) 0 else if (n.split(between).any { it.startsWith(q) }) 1 else if (q in n) 2 else null }
private fun <T> best(list: List<T>, name: (T) -> String, q: String): List<T> =
    list.mapNotNull { t -> rank(name(t), q)?.let { t to it } }.sortedWith(compareBy<Pair<T, Int>> { it.second }.thenBy(Collator.getInstance()) { name(it.first) }).map { it.first }

/** [of] is whose shared groups to list under the matches: the one person found, or everyone named in "Asha and Ben". */
data class Found(val people: List<Friend> = emptyList(), val groups: List<Group> = emptyList(), val of: List<String> = emptyList())

/** What a typed name finds: at most five, people and groups together. "Asha and Ben" finds both people. */
fun findAnswers(typed: String, people: List<Friend>, groups: List<Group>, me: String): Found {
    val q = plain(typed); if (q.isEmpty()) return Found()
    val open = splitGroups(groups, me); val parts = q.split(also).filter { it.isNotEmpty() }
    if (parts.size > 1) {
        val each = parts.map { p -> best(people, { it.displayName }, p).firstOrNull() }.distinct()
        if (each.size > 1 && each.none { it == null }) return each.filterNotNull().let { all -> Found(all, best(open, { it.name }, q).take((5 - all.size).coerceAtLeast(0)), all.map { it.userId }) }
    }
    val ps = best(people, { it.displayName }, q); val gs = best(open, { it.name }, q); val shown = ps.take((5 - gs.size).coerceAtLeast(3))
    return Found(shown, gs.take(5 - shown.size), if (ps.size == 1) listOf(ps[0].userId) else emptyList())
}

/** Where the last split went. Kept only while the app runs: opening it again starts on Personal. */
data class LastSplit(val at: Long, val group: String?, val people: List<String>)
/** [same]: it is where the split before this one went. */
data class Start(val group: String? = null, val people: List<String> = emptyList(), val same: Boolean = false)
const val SAME_PLACE_MS = 10 * 60_000L

/** Where Add expense starts: a group's page is that group and a person's page that person. Anywhere else it is Personal, or for ten minutes after a split the same place as that split. */
fun startPlace(group: String?, person: String?, last: LastSplit?, now: Long): Start = when {
    group != null -> Start(group)
    person != null -> Start(people = listOf(person))
    last != null && now - last.at in 0 until SAME_PLACE_MS && (last.group != null || last.people.isNotEmpty()) -> Start(last.group, last.people, true)
    else -> Start()
}

private fun first(name: String) = name.trim().split(Regex("\\s+")).first()
/** "Asha", "Asha and Ben", "Asha, Ben and Chitra". */
fun andList(names: List<String>) = if (names.size < 2) names.firstOrNull() ?: "" else names.dropLast(1).joinToString(", ") + " and " + names.last()

/** Where it goes, said three times: in the box at the top, on the line under it and on Save. */
data class Destination(val box: String, val line: String, val save: String)
/** [out] are the names left out of a group's split; [people] those picked without a group. */
fun destination(group: String?, personal: Boolean, size: Int, out: List<String> = emptyList(), people: List<String> = emptyList(), same: Boolean = false): Destination {
    fun short(names: List<String>) = withNames(names.map(::first))
    fun say(box: String, line: String, save: String) = Destination(box, if (same) "Same as your last split · $line" else line, save)
    if (personal || group == null && people.isEmpty()) return Destination("Personal", "Only you see it", "Save to Personal")
    if (group == null) return say("With ${short(people)}", "${people.size + 1} people, no group", "Save with ${short(people)}")
    val n = size - out.size
    return say(if (out.isEmpty()) group else "$group without ${short(out)}", "$n ${if (n == 1) "person" else "people"}", "Save to $group")
}
