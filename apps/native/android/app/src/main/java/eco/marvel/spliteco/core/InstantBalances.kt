package eco.marvel.spliteco.core

import kotlin.math.min
import kotlin.math.roundToLong

// The balances with splits that are still saving added in (lib/instant-balances.ts). Every sum is the server's own, so what shows at once is what
// the server says a moment later. Where its answer lacks what a sum needs, that figure stays as it was rather than guessed.

/** A split to add to the balances, or, for the old version of a changed one, to take out. */
data class Entered(val e: Expense, val out: Boolean = false)

private typealias Nets = LinkedHashMap<String, LinkedHashMap<String, Long>>
private fun Nets.add(currency: String, who: String, cents: Long) { getOrPut(currency) { LinkedHashMap() }.merge(who, cents, Long::plus) }
/** What each person on it paid less their share. An open split counts for nothing yet. */
private fun Entered.nets(): Map<String, Long> {
    val n = LinkedHashMap<String, Long>(); if (e.isOpen) return n
    val sign = if (out) -1 else 1
    e.payers.forEach { n.merge(it.userId, sign * it.paidCents, Long::plus) }; e.shares.forEach { n.merge(it.userId, -sign * it.owedCents, Long::plus) }
    return n
}
private fun List<Money>.plus(currency: String, cents: Long) = (if (any { it.currency == currency }) map { if (it.currency == currency) it.copy(amountCents = it.amountCents + cents) else it } else this + Money(currency, cents)).filter { it.amountCents != 0L }

/** The fewest payments that settle everyone: the largest debt to the largest credit, again and again. */
fun simplifyDebts(nets: Map<String, Map<String, Long>>): List<Transfer> = nets.keys.sorted().flatMap { currency ->
    val owed = nets.getValue(currency).filterValues { it > 0 }.toMutableMap(); val owing = nets.getValue(currency).filterValues { it < 0 }.mapValues { -it.value }.toMutableMap(); val out = mutableListOf<Transfer>()
    val most = compareByDescending<Map.Entry<String, Long>> { it.value }.thenBy { it.key }
    while (owed.isNotEmpty() && owing.isNotEmpty()) {
        val to = owed.entries.minWith(most).key; val from = owing.entries.minWith(most).key; val cents = min(owed.getValue(to), owing.getValue(from))
        out += Transfer(from, to, currency, cents)
        if (owed.merge(to, -cents, Long::plus) == 0L) owed -= to
        if (owing.merge(from, -cents, Long::plus) == 0L) owing -= from
    }
    out
}

/** Each pair on their own, for a group that doesn't simplify: the debts there were, and the new ones. */
private fun pairwise(before: List<Transfer>, entered: List<Entered>): List<Transfer> {
    val owed = sortedMapOf<String, java.util.TreeMap<Pair<String, String>, Long>>()
    fun add(currency: String, from: String, to: String, cents: Long) { if (from == to || cents == 0L) return
        val first = from < to; owed.getOrPut(currency) { java.util.TreeMap(compareBy<Pair<String, String>>({ it.first }, { it.second })) }.merge(if (first) from to to else to to from, if (first) cents else -cents, Long::plus) }
    before.forEach { add(it.currency, it.fromUserId, it.toUserId, it.amountCents) }
    for (x in entered) { if (x.e.isOpen) continue
        val paid = x.e.payers.filter { it.paidCents > 0 }; val total = paid.sumOf { it.paidCents }; if (total <= 0) continue
        for (s in x.e.shares) if (s.owedCents > 0) { var left = s.owedCents
            paid.forEachIndexed { i, p -> val part = if (i == paid.lastIndex) left else (s.owedCents.toDouble() * p.paidCents / total).roundToLong(); left -= part; add(x.e.currency, s.userId, p.userId, if (x.out) -part else part) }
        }
    }
    return owed.flatMap { (currency, pairs) -> pairs.mapNotNull { (p, c) -> if (c > 0) Transfer(p.first, p.second, currency, c) else if (c < 0) Transfer(p.second, p.first, currency, -c) else null } }
}

fun Balances.with(entered: List<Entered>, me: String): Balances {
    if (entered.isEmpty()) return this
    var overall = overallBalances; var sums = groups
    for (x in entered) { val mine = x.nets()[me] ?: 0; if (mine == 0L) continue
        overall = overall.plus(x.e.currency, mine); sums = sums.map { if (it.groupId == x.e.groupId) it.copy(actorBalances = it.actorBalances.plus(x.e.currency, mine)) else it }
    }
    if (nets == null) return copy(overallBalances = overall, groups = sums)
    val all = Nets(); nets.forEach { all.add(it.currency, it.userId, it.amountCents) }; entered.forEach { x -> x.nets().forEach { (who, c) -> all.add(x.e.currency, who, c) } }
    val between = HashMap<String, List<Money>>()
    for (t in simplifyDebts(all)) { if (t.fromUserId != me && t.toUserId != me) continue
        val other = if (t.toUserId == me) t.fromUserId else t.toUserId; between[other] = between[other].orEmpty().plus(t.currency, if (t.toUserId == me) t.amountCents else -t.amountCents)
    }
    return copy(overallBalances = overall, groups = sums, nets = all.flatMap { (c, m) -> m.filterValues { it != 0L }.map { Net(it.key, c, it.value) } }, friends = friends.map { it.copy(netBalances = between[it.userId].orEmpty()) })
}

/** [entered] holds only this group's. */
fun GroupBalances.with(entered: List<Entered>): GroupBalances {
    if (entered.isEmpty()) return this
    if (!simplifyDebts) return copy(transfers = pairwise(transfers, entered))
    if (members.isEmpty()) return this
    val all = Nets(); members.forEach { m -> m.balances.forEach { all.add(it.currency, m.userId, it.amountCents) } }; entered.forEach { x -> x.nets().forEach { (who, c) -> all.add(x.e.currency, who, c) } }
    return copy(members = members.map { m -> m.copy(balances = all.mapNotNull { (c, l) -> l[m.userId]?.takeIf { it != 0L }?.let { Money(c, it) } }) }, transfers = simplifyDebts(all))
}
