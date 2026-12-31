import Foundation

// What Insights shows (lib/insights.ts, lib/insights-source.ts). The server adds it up; until it has answered, or when it can't, the same
// sums are made here from the expenses on this phone. Android's twin is core/InsightSums.kt.

/// What the page is narrowed to. `whole` counts whole bills instead of your share.
nonisolated struct SpendFilters: Hashable, Sendable {
    var group: String?
    var person: String?
    var category: Category?
    var whole = false
    var any: Bool { self != SpendFilters() }
}
nonisolated struct SpendQuestion: Hashable, Sendable {
    var range: SpendRange
    var currency: String
    var personal = true
    var by = SpendFilters()

    /// As the server takes it. One group is asked for as it is, Personal or not.
    var params: [String: String] {
        var p = ["range": range.rawValue, "currency": currency, "tz": "\(TimeZone.current.secondsFromGMT() / 60)", "personal": personal || by.group != nil ? "1" : "0", "basis": by.whole ? "total" : "share", "totals": "groups,people"]
        p["group"] = by.group; p["category"] = by.category?.rawValue; p["person"] = by.person
        return p
    }
    /// The expenses behind the figures, the largest first, in `days` of the range.
    func list(_ days: DaySpan, limit: Int) -> [String: String] {
        var p = ["currency": currency, "limit": "\(limit)", "sort": by.whole ? "amount" : "share"]
        if !by.whole { p["mine"] = "1" }
        if !personal, by.group == nil { p["personal"] = "0" }
        p["group"] = by.group; p["category"] = by.category?.rawValue; p["person"] = by.person; p["from"] = days.start; p["to"] = days.end
        return p
    }
}
nonisolated struct Tally<Key: Hashable & Sendable>: Hashable, Sendable { var key: Key; var cents: Int; var count: Int }
/// An expense that counts, and how much of it does.
nonisolated struct Counted: Hashable, Identifiable, Sendable {
    var e: Expense
    var cents: Int
    var id: String { e.id }
    var day: String { String(e.expenseDate.prefix(10)) }
}
nonisolated struct SpentBefore: Hashable, Sendable { var start: String; var end: String; var cents: Int }
nonisolated struct Figures: Hashable, Sendable {
    var span: DaySpan
    /// In this currency, whatever the range and filters.
    var allCount: Int
    var total: Int
    var count: Int
    var firstDay: String?
    /// Not narrowed by its own filter, like `groups` and `people`: it is what you choose from.
    var categories: [Tally<Category>]
    var days: [Tally<String>]
    var before: SpentBefore?
    /// Nil is no group.
    var groups: [Tally<String?>]
    /// An expense counts once for each person in it.
    var people: [Tally<String>]
    var rows: [Counted] = []
}

nonisolated extension Expense {
    /// In your Personal group, or in no group with nobody else on it.
    func isPersonal(_ me: String, _ personal: String?) -> Bool {
        if let groupId { return groupId == personal }
        return shares.allSatisfy { $0.userId == me } && payers.allSatisfy { $0.userId == me }
    }
    /// The others in it: they owe a part or paid one.
    func peopleIn(_ me: String) -> Set<String> { Set(shares.filter { $0.owedCents > 0 }.map(\.userId) + payers.filter { $0.paidCents > 0 }.map(\.userId)).subtracting([me]) }
    func counts(_ me: String, whole: Bool) -> Int { whole ? amountCents : shares.first { $0.userId == me }?.owedCents ?? 0 }
}
/// Most used first.
nonisolated func currencies(_ expenses: [Expense], me: String, whole: Bool) -> [String] {
    let by = Dictionary(grouping: expenses.filter { $0.deletedAt == nil && $0.counts(me, whole: whole) > 0 }, by: \.currency).mapValues(\.count)
    return by.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.map(\.key)
}

nonisolated extension SpendRange {
    private var months: Int { switch self { case .m3: 3; case .m6: 6; default: 12 } }
    var byWeek: Bool { self == .m1 || self == .m3 }
    private func month(_ d: Date, _ by: Int) -> Date { let c = Calendar.current; return c.date(byAdding: .month, value: by, to: c.date(from: c.dateComponents([.year, .month], from: d))!)! }
    /// 1M is the last 30 days; the others are calendar months ending with this one.
    func span(_ today: Date) -> DaySpan {
        switch self {
        case .all: DaySpan()
        case .m1: DaySpan(start: Day.iso(Day.adding(-29, to: today)), end: Day.iso(today))
        default: DaySpan(start: Day.iso(month(today, 1 - months)), end: Day.iso(today))
        }
    }
    /// What a range is compared with: as many days or months before it, up to the same day of the month.
    func before(_ today: Date) -> (start: String, end: String)? {
        if self == .all { return nil }
        if self == .m1 { return (Day.iso(Day.adding(-59, to: today)), Day.iso(Day.adding(-30, to: today))) }
        let c = Calendar.current, back = month(today, -months), last = c.range(of: .day, in: .month, for: back)!.count, d = c.component(.day, from: today)
        let day = d == c.range(of: .day, in: .month, for: today)!.count ? last : min(d, last)
        return (Day.iso(month(today, 1 - 2 * months)), Day.iso(Day.adding(day - 1, to: back)))
    }
    func beforeWords(_ b: SpentBefore, today: Date = .now) -> String {
        if self == .m1 { return "the 30 days before" }
        let c = Calendar.current, from = Day.date(b.start), to = Day.date(b.end)
        func day(_ d: Date, _ year: Bool) -> String { d.formatted(year ? .dateTime.day().month(.abbreviated).year() : .dateTime.day().month(.abbreviated)) }
        let y = c.component(.year, from: to)
        return "\(day(from, c.component(.year, from: from) != y)) – \(day(to, y != c.component(.year, from: today)))"
    }
}
nonisolated extension Day {
    static func adding(_ days: Int, to d: Date) -> Date { Calendar.current.date(byAdding: .day, value: days, to: d)! }
}

private nonisolated func addUp<K: Hashable & Sendable>(_ rows: [Counted], name: (K) -> String, _ keys: (Counted) -> [K]) -> [Tally<K>] {
    var by: [K: Tally<K>] = [:]
    for r in rows { for k in keys(r) { var t = by[k] ?? Tally(key: k, cents: 0, count: 0); t.cents += r.cents; t.count += 1; by[k] = t } }
    return by.values.sorted { a, b in a.cents != b.cents ? a.cents > b.cents : a.count != b.count ? a.count > b.count : name(a.key) < name(b.key) }
}
/// `loadedFrom`: the oldest day on this phone when its list was cut short; a period that starts before it isn't compared with.
nonisolated func figures(_ expenses: [Expense], me: String, _ q: SpendQuestion, personal: String?, loadedFrom: String? = nil, today: Date = .now) -> Figures {
    let by = q.by
    let all = expenses.filter { $0.deletedAt == nil && $0.currency == q.currency && (q.personal || by.group != nil || !$0.isPersonal(me, personal)) }.map { Counted(e: $0, cents: $0.counts(me, whole: by.whole)) }.filter { $0.cents > 0 }
    func person(_ l: [Counted]) -> [Counted] { if let p = by.person { l.filter { $0.e.peopleIn(me).contains(p) } } else { l } }
    func category(_ l: [Counted]) -> [Counted] { if let c = by.category { l.filter { $0.e.category == c } } else { l } }
    let inGroup = if let g = by.group { all.filter { g == personal ? $0.e.isPersonal(me, personal) : $0.e.groupId == g } } else { all }
    let span = q.range.span(today), grouped = person(inGroup), filtered = category(grouped)
    func inside(_ l: [Counted]) -> [Counted] { l.filter { span.contains($0.day) } }
    let rows = inside(filtered)
    var before: SpentBefore?
    if let b = q.range.before(today), loadedFrom.map({ $0 < b.start }) ?? true, filtered.contains(where: { $0.day <= b.end }) {
        let w = DaySpan(start: b.start, end: b.end)
        before = SpentBefore(start: b.start, end: b.end, cents: filtered.filter { w.contains($0.day) }.reduce(0) { $0 + $1.cents })
    }
    return Figures(span: span, allCount: all.count, total: rows.reduce(0) { $0 + $1.cents }, count: rows.count, firstDay: rows.map(\.day).min(),
        categories: addUp(inside(grouped), name: \.rawValue) { [$0.e.category] },
        days: addUp(rows, name: { $0 }) { [$0.day] }, before: before,
        groups: addUp(inside(category(person(all))), name: { $0 ?? "" }) { [$0.e.isPersonal(me, personal) ? personal : $0.e.groupId] },
        people: addUp(inside(category(inGroup)), name: { $0 }) { Array($0.e.peopleIn(me)) },
        rows: rows.sorted { a, b in a.cents != b.cents ? a.cents > b.cents : a.day != b.day ? a.day > b.day : a.e.createdAt > b.e.createdAt })
}
nonisolated extension Insights {
    /// The server's figures, or nil when it left out what was asked: an older one ignores what it doesn't know.
    func figures(_ q: SpendQuestion) -> Figures? {
        let by = q.by
        guard groupId == by.group, category == by.category, personId == by.person, (basis == "total") == by.whole, let groups, let people else { return nil }
        return Figures(span: window, allCount: allCount, total: totalCents, count: count, firstDay: firstDay, categories: categories.map { Tally(key: $0.category, cents: $0.cents, count: $0.count) },
            days: days.map { Tally(key: $0.day, cents: $0.cents, count: $0.count) }, before: previous.map { SpentBefore(start: $0.start, end: $0.end, cents: $0.totalCents) },
            groups: groups.map { Tally(key: $0.groupId, cents: $0.cents, count: $0.count) }, people: people.map { Tally(key: $0.userId, cents: $0.cents, count: $0.count) })
    }
}

/// A week, Monday first, or a month, cut to the days the range covers.
nonisolated struct SpendColumn: Hashable, Identifiable, Sendable { var from: String; var to: String; var cents: Int; var count: Int; var id: String { from } }
/// Oldest first, with nothing skipped in between; five years of months at most. All also takes in expenses dated up to a year ahead.
nonisolated func spendColumns(_ f: Figures, week: Bool, today: Date = .now) -> [SpendColumn] {
    let c = Calendar.current, now = Day.iso(today), days = f.days.map(\.key).sorted(), ahead = Day.iso(c.date(byAdding: .year, value: 1, to: today)!)
    guard let oldest = days.first else { return [] }
    let start = f.span.start ?? oldest
    var to = Day.date(f.span.end ?? max(now, days.last { $0 <= ahead } ?? now)), out: [SpendColumn] = []
    while Day.iso(to) >= start, out.count < 60 {
        let first = week ? Day.adding(-((c.component(.weekday, from: to) + 5) % 7), to: to) : c.date(from: c.dateComponents([.year, .month], from: to))!
        let span = DaySpan(start: max(Day.iso(first), start), end: Day.iso(to)), inside = f.days.filter { span.contains($0.key) }
        out.append(SpendColumn(from: span.start!, to: span.end!, cents: inside.reduce(0) { $0 + $1.cents }, count: inside.reduce(0) { $0 + $1.count }))
        to = Day.adding(-1, to: first)
    }
    return out.reversed()
}
nonisolated extension Figures {
    /// A day. All counts from the first expense.
    func perDay(_ today: Date = .now) -> Int {
        guard let from = span.start ?? firstDay else { return total }
        let n = Calendar.current.dateComponents([.day], from: Day.date(from), to: span.end.map(Day.date) ?? Calendar.current.startOfDay(for: today)).day! + 1
        return Int((Double(total) / Double(max(1, n))).rounded())
    }
}
/// A sliver reads "<1%", never "0%".
nonisolated func percent(_ part: Int, of whole: Int) -> String {
    let p = whole > 0 ? Int((Double(part) * 100 / Double(whole)).rounded()) : 0
    return part > 0 && p == 0 ? "<1%" : "\(p)%"
}
/// After the finger lets go: a flick decides, otherwise whether it is past half way. Speeds in points a second.
nonisolated func opensAfter(_ at: Double, width: Double, speed: Double) -> Bool { abs(speed) > 350 ? speed > 0 : at > width / 2 }
