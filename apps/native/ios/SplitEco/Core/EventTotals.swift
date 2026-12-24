import Foundation

/// What one event's expenses add up to, in the currency most of them are in.
/// The same sums as `eventStats` in the web app's event-pages.tsx.
nonisolated struct EventTotals: Equatable, Sendable {
    nonisolated struct Person: Equatable, Sendable { var id: String; var paid = 0; var share = 0; var net: Int { paid - share } }
    var currency: String?
    var total = 0
    var people: [Person] = []
    /// Some expenses are in another currency, and aren't in the sums.
    var mixed = false

    init(_ expenses: [Expense], me: String) {
        var counts: [(String, Int)] = []
        for e in expenses { if let i = counts.firstIndex(where: { $0.0 == e.currency }) { counts[i].1 += 1 } else { counts.append((e.currency, 1)) } }
        let most = counts.map(\.1).max()
        currency = counts.first { $0.1 == most }?.0
        mixed = counts.count > 1
        var sums: [Person] = []
        func add(_ id: String, _ paid: Int, _ share: Int) {
            let i = sums.firstIndex { $0.id == id } ?? { sums.append(Person(id: id)); return sums.count - 1 }()
            sums[i].paid += paid; sums[i].share += share
        }
        for e in expenses where e.currency == currency {
            total += e.amountCents
            for p in e.payers { add(p.userId, p.paidCents, 0) }
            for s in e.shares { add(s.userId, 0, s.owedCents) }
        }
        people = sums.sorted { a, b in a.id == me ? b.id != me : b.id == me ? false : a.net == b.net ? a.id < b.id : a.net > b.net }
    }
    func person(_ id: String) -> Person { people.first { $0.id == id } ?? Person(id: id) }
}

nonisolated extension GroupEvent {
    static let icons = ["🎉", "🎂", "🍕", "🍻", "✈️", "🏖️", "🎄", "🪔", "🎬", "⚽", "🏕️", "💍"]
    var days: String { endDate == nil || endDate == startDate ? Day.label(Day.date(startDate)) : "\(Day.label(Day.date(startDate))) to \(Day.label(Day.date(endDate!)))" }
    func isPast(_ today: String) -> Bool { (endDate ?? startDate) < today }
}
