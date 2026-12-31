import Foundation

// The balances with splits that are still saving added in (lib/instant-balances.ts). Every sum is the
// server's own, so what shows at once is what the server says a moment later. Where its answer lacks
// what a sum needs, that figure stays as it was rather than guessed.

/// A split to add to the balances, or, for the old version of a changed one, to take out.
nonisolated struct Entered: Hashable, Sendable {
    var e: Expense
    var out = false

    /// What each person on it paid less their share. An open split counts for nothing yet.
    var nets: [String: Int] {
        if e.isOpen { return [:] }
        var n: [String: Int] = [:]
        let sign = out ? -1 : 1
        for p in e.payers { n[p.userId, default: 0] += sign * p.paidCents }
        for s in e.shares { n[s.userId, default: 0] -= sign * s.owedCents }
        return n
    }
}

/// Currency, then person, then cents.
private typealias Nets = [String: [String: Int]]

private nonisolated extension [Money] {
    func adding(_ currency: String, _ cents: Int) -> [Money] {
        var out = self
        if let i = out.firstIndex(where: { $0.currency == currency }) { out[i].amountCents += cents } else { out.append(Money(currency: currency, amountCents: cents)) }
        return out.filter { $0.amountCents != 0 }
    }
}

/// The fewest payments that settle everyone: the largest debt to the largest credit, again and again.
nonisolated func simplifyDebts(_ nets: [String: [String: Int]]) -> [Transfer] {
    var out: [Transfer] = []
    for currency in nets.keys.sorted() {
        var owed = nets[currency]!.filter { $0.value > 0 }
        var owing = nets[currency]!.filter { $0.value < 0 }.mapValues { -$0 }
        func most(_ d: [String: Int]) -> String? { d.min { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }?.key }
        while let to = most(owed), let from = most(owing) {
            let cents = min(owed[to]!, owing[from]!)
            out.append(Transfer(fromUserId: from, toUserId: to, currency: currency, amountCents: cents))
            owed[to] = owed[to]! == cents ? nil : owed[to]! - cents
            owing[from] = owing[from]! == cents ? nil : owing[from]! - cents
        }
    }
    return out
}

/// Each pair on their own, for a group that doesn't simplify: the debts there were, and the new ones.
private nonisolated func pairwise(_ before: [Transfer], _ entered: [Entered]) -> [Transfer] {
    nonisolated struct Pair: Hashable { var a: String; var b: String }
    var owed: [String: [Pair: Int]] = [:]
    func add(_ currency: String, _ from: String, _ to: String, _ cents: Int) {
        if from == to || cents == 0 { return }
        let first = from < to
        owed[currency, default: [:]][first ? Pair(a: from, b: to) : Pair(a: to, b: from), default: 0] += first ? cents : -cents
    }
    for t in before { add(t.currency, t.fromUserId, t.toUserId, t.amountCents) }
    for x in entered where !x.e.isOpen {
        let paid = x.e.payers.filter { $0.paidCents > 0 }, total = paid.reduce(0) { $0 + $1.paidCents }
        guard total > 0 else { continue }
        for s in x.e.shares where s.owedCents > 0 {
            var left = s.owedCents
            for (i, p) in paid.enumerated() {
                let part = i == paid.count - 1 ? left : Int((Double(s.owedCents) * Double(p.paidCents) / Double(total)).rounded())
                left -= part
                add(x.e.currency, s.userId, p.userId, x.out ? -part : part)
            }
        }
    }
    return owed.sorted { $0.key < $1.key }.flatMap { currency, pairs in
        pairs.sorted { ($0.key.a, $0.key.b) < ($1.key.a, $1.key.b) }.compactMap { p, c in
            c > 0 ? Transfer(fromUserId: p.a, toUserId: p.b, currency: currency, amountCents: c) : c < 0 ? Transfer(fromUserId: p.b, toUserId: p.a, currency: currency, amountCents: -c) : nil
        }
    }
}

nonisolated extension Balances {
    func with(_ entered: [Entered], me: String) -> Balances {
        if entered.isEmpty { return self }
        var b = self
        for x in entered {
            guard let mine = x.nets[me], mine != 0 else { continue }
            b.overallBalances = b.overallBalances.adding(x.e.currency, mine)
            for i in b.groups.indices where b.groups[i].groupId == x.e.groupId { b.groups[i].actorBalances = b.groups[i].actorBalances.adding(x.e.currency, mine) }
        }
        guard let nets else { return b }
        var all: Nets = [:]
        for n in nets { all[n.currency, default: [:]][n.userId, default: 0] += n.amountCents }
        for x in entered { for (who, c) in x.nets { all[x.e.currency, default: [:]][who, default: 0] += c } }
        var between: [String: [Money]] = [:]
        for t in simplifyDebts(all) where t.fromUserId == me || t.toUserId == me {
            let mine = t.toUserId == me
            between[mine ? t.fromUserId : t.toUserId, default: []] = (between[mine ? t.fromUserId : t.toUserId] ?? []).adding(t.currency, mine ? t.amountCents : -t.amountCents)
        }
        b.nets = all.sorted { $0.key < $1.key }.flatMap { c, m in m.filter { $0.value != 0 }.sorted { $0.key < $1.key }.map { Net(userId: $0.key, currency: c, amountCents: $0.value) } }
        for i in b.friends.indices { b.friends[i].netBalances = between[b.friends[i].userId] ?? [] }
        return b
    }
}

nonisolated extension GroupBalances {
    /// `entered` holds only this group's.
    func with(_ entered: [Entered]) -> GroupBalances {
        if entered.isEmpty { return self }
        var b = self
        if simplifyDebts == false { b.transfers = pairwise(transfers, entered); return b }
        guard let members, !members.isEmpty else { return self }
        var all: Nets = [:]
        for m in members { for x in m.balances { all[x.currency, default: [:]][m.userId, default: 0] += x.amountCents } }
        for x in entered { for (who, c) in x.nets { all[x.e.currency, default: [:]][who, default: 0] += c } }
        b.members = members.map { m in Sum(userId: m.userId, balances: all.keys.sorted().compactMap { c in all[c]?[m.userId].flatMap { $0 == 0 ? nil : Money(currency: c, amountCents: $0) } }) }
        b.transfers = SplitEco.simplifyDebts(all)
        return b
    }
}
