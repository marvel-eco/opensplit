import Foundation

/// Sums in the amount field, as lib/amount-expr.ts has them: × and ÷ bind
/// tighter than + and −, and a trailing operator is ignored while you type.
nonisolated enum Amount {
    static let operators: Set<Character> = ["+", "−", "×", "÷"]

    static func press(_ key: String, on text: String) -> String {
        if key == "⌫" { return String(text.dropLast()) }
        guard let c = key.first else { return text }
        if operators.contains(c) {
            guard let last = text.last else { return "" }
            return operators.contains(last) ? String(text.dropLast()) + key : text + key
        }
        let current = text.split(whereSeparator: { operators.contains($0) }).last.map(String.init) ?? ""
        let tail = text.last.map { operators.contains($0) } ?? true ? "" : current
        if c == "." { return tail.contains(".") ? text : text + (tail.isEmpty ? "0." : ".") }
        if let dot = tail.firstIndex(of: "."), tail.distance(from: dot, to: tail.endIndex) > 2 { return text }
        if tail == "0" { return String(text.dropLast()) + key }
        if tail.filter(\.isNumber).count >= 9 { return text }
        return text + key
    }

    static func cents(_ text: String) -> Int {
        var s = text
        while let l = s.last, operators.contains(l) { s.removeLast() }
        guard !s.isEmpty else { return 0 }
        var nums: [Double] = [], ops: [Character] = [], cur = ""
        for ch in s {
            if operators.contains(ch) {
                guard let n = Double(cur) else { return 0 }
                nums.append(n); ops.append(ch); cur = ""
            } else { cur.append(ch) }
        }
        guard let n = Double(cur) else { return 0 }
        nums.append(n)
        var terms = [nums[0]], signs: [Double] = []
        for (i, op) in ops.enumerated() {
            let n = nums[i + 1]
            switch op {
            case "×": terms[terms.count - 1] *= n
            case "÷": if n == 0 { return 0 }; terms[terms.count - 1] /= n
            default: signs.append(op == "+" ? 1 : -1); terms.append(n)
            }
        }
        var total = terms[0]
        for i in 1..<max(terms.count, 1) where i < terms.count { total += signs[i - 1] * terms[i] }
        let c = (total * 100).rounded()
        return c.isFinite && c > 0 && c < 1e12 ? Int(c) : 0
    }

    static func isSum(_ text: String) -> Bool { text.contains { operators.contains($0) } }

    /// "7200.5" → "7,200.5": grouped as you type, sums kept as typed.
    static func pretty(_ text: String) -> String {
        var out = "", num = ""
        func flush() {
            guard !num.isEmpty else { return }
            let parts = num.split(separator: ".", omittingEmptySubsequences: false)
            out += (Int(parts[0]) ?? 0).formatted(.number) + (parts.count > 1 ? "." + parts[1] : "")
            num = ""
        }
        for ch in text { if operators.contains(ch) { flush(); out += " \(ch) " } else { num.append(ch) } }
        flush()
        return out
    }

    /// Cents back to what you would have typed.
    static func text(_ cents: Int) -> String {
        cents % 100 == 0 ? "\(cents / 100)" : String(format: "%d.%02d", cents / 100, cents % 100)
    }
}

/// The six ways to split. The raw values are the draft's `uiMethod` on the server.
nonisolated enum SplitMode: String, Codable, CaseIterable, Sendable {
    case equal, exact, percentage, shares, adjust, items
    /// What the server stores: extras and items are settled into exact amounts first, as the website does.
    var method: SplitMethod {
        switch self { case .equal: .equal; case .percentage: .percentage; case .shares: .shares; default: .exact }
    }
}

/// One line of a bill, and who had how much of it (lib/itemized.ts).
/// A portion is 1000, a per cent 100, an amount its cents. Amounts and per cents come off the top; portions share what is left.
nonisolated struct ItemShare: Codable, Hashable, Sendable {
    var mode = "portion"; var value = 1000
    /// Measured another way: portions start again at 1, the others from what they pay now.
    func measured(_ m: String, now: Int, of total: Int) -> ItemShare {
        switch m {
        case "pct": ItemShare(mode: m, value: total > 0 ? min(10000, Int((Double(now) * 100 / Double(total)).rounded()) * 100) : 0)
        case "exact": ItemShare(mode: m, value: now)
        default: ItemShare()
        }
    }
    /// The number as you would type it, and back.
    var typed: String { mode == "exact" ? Amount.text(value) : Division.plain(Double(value) / (mode == "pct" ? 100 : 1000)) }
    func set(_ n: Double, of total: Int) -> ItemShare {
        let n = n.isFinite ? max(0, n) : 0
        switch mode {
        case "pct": return ItemShare(mode: mode, value: Int((min(n, 100) * 100).rounded()))
        case "exact": return ItemShare(mode: mode, value: min(total, Int((min(n, 1e9) * 100).rounded())))
        default: return ItemShare(value: Int((min(n, 99) * 1000).rounded()))
        }
    }
    func step(_ by: Double, of total: Int) -> ItemShare {
        // Half portions, and never down to nothing: that is what tapping the face is for.
        let now = Double(value) / (mode == "portion" ? 1000 : 100)
        return set(mode == "portion" ? max(0.5, now + by / 2) : now + by * (mode == "pct" ? 5 : 10), of: total)
    }
}
nonisolated struct BillItem: Codable, Hashable, Identifiable, Sendable {
    var key = UUID().uuidString
    var name = ""
    var qtyText = "1"
    var unitText = ""
    var totalText = ""
    var shares: [String: ItemShare] = [:]
    var id: String { key }
    var uneven: Bool { Set(shares.values).count > 1 || shares.values.contains { $0.mode != "portion" } }

    var total: Int? {
        if let t = Self.cents(totalText) { return t }
        guard let unit = Self.cents(unitText) else { return nil }
        let q = qtyText.trimmingCharacters(in: .whitespaces)
        guard let qty = Double(q.isEmpty ? "1" : q), qty > 0 else { return nil }
        return Int((Double(unit) * qty).rounded())
    }
    static func cents(_ text: String) -> Int? {
        let t = text.trimmingCharacters(in: .whitespaces).replacing(",", with: "")
        guard !t.isEmpty, let n = Double(t), n >= 0, n.isFinite else { return nil }
        return Int((n * 100).rounded())
    }
    /// Each person's part, and what is still not assigned (negative when it is too much).
    func amounts(order: [String]) -> (parts: [(String, Int)], gap: Int) {
        guard let total else { return ([], 0) }
        var out: [(String, Int)] = [], fixed = 0, portions: [(String, Double)] = []
        for who in Division.ordered(Array(shares.keys), as: order) {
            let s = shares[who]!
            switch s.mode {
            case "exact": out.append((who, s.value)); fixed += s.value
            case "pct": let v = Int((Double(total * s.value) / 10000).rounded()); out.append((who, v)); fixed += v
            default: portions.append((who, Double(s.value)))
            }
        }
        let rest = total - fixed
        guard !portions.isEmpty, rest > 0 else { return (out + portions.map { ($0.0, 0) }, rest) }
        return (out + zip(portions.map(\.0), allocate(rest, portions.map(\.1))), 0)
    }
}
/// Tax, service or a discount, spread by what each person had.
nonisolated struct BillAdjustment: Codable, Hashable, Identifiable, Sendable {
    var key = UUID().uuidString
    var kind = "tax"
    var label = "Tax"
    var mode = "amount"
    var valueText = ""
    var id: String { key }
    func cents(of subtotal: Int) -> Int {
        guard let n = Double(valueText.trimmingCharacters(in: .whitespaces)), n >= 0, n.isFinite else { return 0 }
        let c = mode == "pct" ? Int((Double(subtotal) * n / 100).rounded()) : Int((n * 100).rounded())
        return kind == "discount" ? -c : c
    }
}

/// Splits a total by weights so the parts add up exactly: whole units first,
/// then one more to the largest remainders, earlier entries winning ties.
nonisolated func allocate(_ total: Int, _ weights: [Double]) -> [Int] {
    let sum = weights.reduce(0, +)
    guard sum > 0, total != 0 else { return weights.map { _ in 0 } }
    let raw = weights.map { Double(total) * $0 / sum }
    var out = raw.map { Int($0.rounded(.down)) }
    let rest = raw.map { $0 - $0.rounded(.down) }
    let order = rest.indices.sorted { rest[$0] != rest[$1] ? rest[$0] > rest[$1] : $0 < $1 }
    for i in 0..<max(0, total - out.reduce(0, +)) { out[order[i % order.count]] += 1 }
    return out
}

nonisolated struct Itemized: Equatable, Sendable { var owed: [String: Int] = [:]; var subtotal = 0; var total = 0; var problems = 0 }
nonisolated func itemize(_ items: [BillItem], _ adjustments: [BillAdjustment], order: [String]) -> Itemized {
    var r = Itemized()
    // The order people first appear in decides who gets a spare cent, as on the website.
    var seen: [String] = []
    for it in items {
        let (parts, gap) = it.amounts(order: order)
        if it.total == nil || it.shares.isEmpty || gap != 0 { r.problems += 1 }
        r.subtotal += it.total ?? 0
        for (who, c) in parts { if r.owed[who] == nil { seen.append(who) }; r.owed[who, default: 0] += c }
    }
    let extra = adjustments.reduce(0) { $0 + $1.cents(of: r.subtotal) }
    r.total = r.subtotal + extra
    if extra != 0, !seen.isEmpty {
        for (who, c) in zip(seen, allocate(abs(extra), seen.map { Double(r.owed[$0]!) })) { r.owed[who]! += extra < 0 ? -c : c }
    }
    return r
}

/// An unfinished split as it is kept on the server, the same shape the website saves.
nonisolated struct DraftState: Codable, Hashable, Sendable {
    var uiMethod: SplitMode
    var selectedIds: [String]
    var exactMap: [String: String]
    var pctMap: [String: String]
    var sharesMap: [String: String]
    var adjMap: [String: String]
    var billItems: [BillItem]
    var billAdjs: [BillAdjustment]
}

/// How an amount is divided while you edit it. The server does the final sum;
/// this one shows the parts and says when a split doesn't add up.
nonisolated struct Division: Equatable, Sendable {
    var mode: SplitMode = .equal
    /// Everyone who could be in it, in order.
    var people: [String] = []
    var included: Set<String> = []
    /// What was typed or stepped to. Anyone left out follows an even split.
    var exact: [String: String] = [:]
    var percent: [String: String] = [:]
    var shares: [String: String] = [:]
    var extra: [String: String] = [:]
    var items: [BillItem] = []
    var adjustments: [BillAdjustment] = []

    var active: [String] { people.filter { included.contains($0) } }

    static func ordered(_ ids: [String], as order: [String]) -> [String] {
        ids.sorted { (order.firstIndex(of: $0) ?? .max, $0) < (order.firstIndex(of: $1) ?? .max, $1) }
    }

    /// What a stepper shows for someone, in the mode's own unit (cents, per cent or shares).
    func value(_ id: String, total: Int) -> Double {
        switch mode {
        case .exact: exact[id].map { Double(Amount.cents($0)) } ?? Double(even(total)[id] ?? 0)
        case .percentage: percent[id].map { Double($0) ?? 0 } ?? Double(even(10000)[id] ?? 0) / 100
        case .shares: shares[id].map { Double($0) ?? 1 } ?? 1
        case .adjust: extra[id].map { Double(Amount.cents($0)) } ?? 0
        default: 0
        }
    }
    mutating func set(_ id: String, _ v: Double) {
        let v = max(0, v)
        switch mode {
        case .exact: exact[id] = Amount.text(Int(v.rounded()))
        case .percentage: percent[id] = Self.plain(min(v, 100))
        case .shares: shares[id] = Self.plain(min(v, 99))
        case .adjust: extra[id] = Amount.text(Int(v.rounded()))
        default: break
        }
    }
    static func plain(_ v: Double) -> String {
        let r = (v * 100).rounded() / 100
        return r == r.rounded() ? "\(Int(r))" : "\(r)"
    }

    /// The server's rule for an equal split: the spare cents go to the first ids in order.
    private func even(_ total: Int) -> [String: Int] { by(total) { _ in 1 } }
    private func by(_ total: Int, _ weight: (String) -> Double) -> [String: Int] {
        let ids = active.sorted()
        return Dictionary(uniqueKeysWithValues: zip(ids, allocate(total, ids.map(weight))))
    }

    /// Each person's part, in cents.
    func parts(of total: Int) -> [String: Int] {
        switch mode {
        case .equal: return even(total)
        case .exact: return Dictionary(uniqueKeysWithValues: active.map { ($0, Int(value($0, total: total))) })
        case .percentage:
            // Until it reaches 100%, everyone's own percentage is shown as it is.
            let w = Dictionary(uniqueKeysWithValues: active.map { ($0, (value($0, total: total) * 100).rounded()) })
            if w.values.reduce(0, +) == 10000 { return by(total) { w[$0]! } }
            return w.mapValues { Int((Double(total) * $0 / 10000).rounded()) }
        case .shares: return by(total) { (value($0, total: total) * 1000).rounded() }
        case .adjust:
            let extras = active.map { Int(value($0, total: total)) }, sum = extras.reduce(0, +)
            guard sum <= total else { return Dictionary(uniqueKeysWithValues: zip(active, extras)) }
            let base = allocate(total - sum, active.map { _ in 1 })
            return Dictionary(uniqueKeysWithValues: active.indices.map { (active[$0], base[$0] + extras[$0]) })
        case .items: return itemize(items, adjustments, order: people).owed
        }
    }

    /// Nil when it adds up; otherwise what is left to do, in words.
    func problem(total: Int, currency: String) -> String? {
        if mode == .items {
            if items.isEmpty { return "Add the items first" }
            let r = itemize(items, adjustments, order: people)
            if r.problems > 0 { return "\(r.problems) \(r.problems == 1 ? "item isn't" : "items aren't") finished" }
            let d = total - r.total
            return d == 0 ? nil : d > 0 ? "\(d.money(currency)) left to split" : "\(d.money(currency)) too much"
        }
        if active.isEmpty { return "Pick at least one person" }
        switch mode {
        case .exact:
            let d = total - parts(of: total).values.reduce(0, +)
            return d == 0 ? nil : d > 0 ? "\(d.money(currency)) left to split" : "\(d.money(currency)) too much"
        case .percentage:
            let d = 10000 - active.reduce(0) { $0 + Int((value($1, total: total) * 100).rounded()) }
            return d == 0 ? nil : "\(Self.plain(Double(abs(d)) / 100))% \(d > 0 ? "left to split" : "too much")"
        case .shares: return active.contains { value($0, total: total) > 0 } ? nil : "Give someone at least one share"
        case .adjust: return active.reduce(0) { $0 + Int(value($1, total: total)) } > total ? "Extras are more than the total" : nil
        default: return nil
        }
    }

    func inputs(total: Int) -> [ParticipantInput] {
        let parts = parts(of: total)
        switch mode {
        case .equal: return active.map { ParticipantInput(userId: $0) }
        case .percentage: return active.map { ParticipantInput(userId: $0, percentage: value($0, total: total)) }
        case .shares: return active.filter { value($0, total: total) > 0 }.map { ParticipantInput(userId: $0, shares: value($0, total: total)) }
        case .exact, .adjust: return active.map { ParticipantInput(userId: $0, exactCents: parts[$0] ?? 0) }
        case .items: return people.filter { (parts[$0] ?? 0) > 0 }.map { ParticipantInput(userId: $0, exactCents: parts[$0]) }
        }
    }

    var draft: DraftState {
        DraftState(uiMethod: mode, selectedIds: active, exactMap: exact, pctMap: percent, sharesMap: shares, adjMap: extra, billItems: items, billAdjs: adjustments)
    }

    init(mode: SplitMode = .equal, people: [String] = [], included: Set<String>? = nil, exact: [String: String] = [:], percent: [String: String] = [:], shares: [String: String] = [:], extra: [String: String] = [:], items: [BillItem] = [], adjustments: [BillAdjustment] = []) {
        self.mode = mode; self.people = people; self.included = included ?? Set(people)
        self.exact = exact; self.percent = percent; self.shares = shares; self.extra = extra; self.items = items; self.adjustments = adjustments
    }

    /// The split an expense was saved with, ready to change.
    init(of e: Expense, people group: [String]) {
        var people = group
        for id in e.shares.map(\.userId) where !people.contains(id) { people.append(id) }
        if let d = e.draftState {
            self.init(mode: d.uiMethod, people: people, included: d.selectedIds.isEmpty ? Set(e.shares.map(\.userId)) : Set(d.selectedIds),
                exact: d.exactMap, percent: d.pctMap, shares: d.sharesMap, extra: d.adjMap, items: d.billItems, adjustments: d.billAdjs)
            return
        }
        let typed = Dictionary(uniqueKeysWithValues: e.shares.map { ($0.userId, $0.shareInput ?? "") })
        let mode: SplitMode = switch e.splitMethod { case .equal: .equal; case .percentage: .percentage; case .shares: .shares; case .exact, .itemized: .exact }
        self.init(mode: mode, people: people, included: Set(e.shares.map(\.userId)),
            exact: mode == .exact ? Dictionary(uniqueKeysWithValues: e.shares.map { ($0.userId, Amount.text($0.owedCents)) }) : [:],
            percent: mode == .percentage ? typed : [:], shares: mode == .shares ? typed : [:])
    }
}

// MARK: Between two people (lib/balance-breakdown.ts)

nonisolated extension Expense {
    /// What `debtor` owes `creditor` for this expense: each share is spread over the payers.
    private func owes(_ debtor: String, _ creditor: String) -> Int {
        guard debtor != creditor else { return 0 }
        let paid = payers.filter { $0.paidCents > 0 }, total = paid.reduce(0) { $0 + $1.paidCents }
        guard total > 0 else { return 0 }
        var owed = 0
        for s in shares where s.userId == debtor && s.owedCents > 0 {
            var left = s.owedCents
            for (i, p) in paid.enumerated() {
                let part = i == paid.count - 1 ? left : Int((Double(s.owedCents * p.paidCents) / Double(total)).rounded())
                left -= part
                if p.userId == creditor { owed += part }
            }
        }
        return owed
    }
    /// What they owe you, less what you owe them.
    func between(_ me: String, _ other: String) -> Int { owes(other, me) - owes(me, other) }
    /// They paid for it or have a share in it.
    func has(_ id: String) -> Bool { payers.contains { $0.userId == id } || shares.contains { $0.userId == id } }
}

// MARK: A person's page (lib/person-page.ts)

nonisolated extension Settlement {
    func isBetween(_ a: String, _ b: String) -> Bool { (fromUserId == a && toUserId == b) || (fromUserId == b && toUserId == a) }
}
/// What stands between two people from everything without a group, by currency. Positive: they owe you.
nonisolated func withoutGroup(_ expenses: [Expense], _ payments: [Settlement], me: String, other: String) -> [String: Int] {
    var sums: [String: Int] = [:]
    for e in expenses where e.groupId == nil && !e.isOpen { sums[e.currency, default: 0] += e.between(me, other) }
    for p in payments where p.groupId == nil && p.isBetween(me, other) { sums[p.currency, default: 0] += p.fromUserId == me ? p.amountCents : -p.amountCents }
    return sums.filter { $0.value != 0 }
}
/// "Asha", "Asha and Ben", "Asha and 2 others".
nonisolated func withNames(_ names: [String]) -> String {
    switch names.count { case 0: ""; case 1: names[0]; case 2: "\(names[0]) and \(names[1])"; default: "\(names[0]) and \(names.count - 1) others" }
}

// MARK: Your spending (home-insights.tsx, lib/budgets.ts)

nonisolated enum SpendRange: String, CaseIterable, Identifiable, Sendable {
    case m1 = "1M", m3 = "3M", m6 = "6M", y1 = "1Y", all = "All"
    var id: String { rawValue }
}
nonisolated struct SpendRow: Hashable, Sendable { var day: String; var cents: Int; var category: Category }
nonisolated struct SpendPoint: Hashable, Sendable { var label: String; var cents: Int; var count: Int; var top: Category? }

/// Your share of each expense in one currency.
nonisolated func spendRows(_ expenses: [Expense], me: String, currency: String) -> [SpendRow] {
    expenses.compactMap { e in
        guard e.currency == currency, let s = e.shares.first(where: { $0.userId == me }), s.owedCents > 0 else { return nil }
        return SpendRow(day: String(e.expenseDate.prefix(10)), cents: s.owedCents, category: e.category)
    }
}

/// 1M is the last 30 days as a running total; longer ranges are calendar months.
nonisolated func spendSeries(_ rows: [SpendRow], range: SpendRange, now: Date = .now) -> [SpendPoint] {
    let cal = Calendar.current
    func point(_ label: String, _ inside: [SpendRow]) -> SpendPoint {
        let by = Dictionary(grouping: inside, by: \.category).mapValues { $0.reduce(0) { $0 + $1.cents } }
        return SpendPoint(label: label, cents: inside.reduce(0) { $0 + $1.cents }, count: inside.count, top: by.max { ($0.value, $1.key.rawValue) < ($1.value, $0.key.rawValue) }?.key)
    }
    if range == .m1 {
        let days = (0..<30).map { cal.date(byAdding: .day, value: $0 - 29, to: now)! }
        let first = Day.iso(days[0])
        return days.map { d in let k = Day.iso(d); return point(d.formatted(.dateTime.day().month(.abbreviated)), rows.filter { $0.day >= first && $0.day <= k }) }
    }
    let month = cal.date(from: cal.dateComponents([.year, .month], from: now))!
    var n = range == .m3 ? 3 : range == .m6 ? 6 : 12
    if range == .all {
        let first = Day.date(rows.map(\.day).min() ?? Day.iso(now)), a = cal.dateComponents([.year, .month], from: first), b = cal.dateComponents([.year, .month], from: now)
        n = max(2, (b.year! - a.year!) * 12 + b.month! - a.month! + 1)
    }
    return (0..<n).map { i in
        let d = cal.date(byAdding: .month, value: i - n + 1, to: month)!, k = Day.iso(d).prefix(7)
        let year = cal.component(.year, from: d) == cal.component(.year, from: now)
        return point(d.formatted(year ? .dateTime.month(.wide) : .dateTime.month(.wide).year()), rows.filter { $0.day.hasPrefix(k) })
    }
}

nonisolated struct BudgetUse: Equatable, Sendable { var spent: Int; var limit: Int; var fraction: Double; var over: Int; var projected: Int? }
/// One budget against this calendar month, up to today.
nonisolated func budgetUse(_ rows: [SpendRow], category: String, limit: Int, now: Date = .now) -> BudgetUse {
    let today = Day.iso(now), cal = Calendar.current, d = cal.component(.day, from: now)
    let spent = rows.filter { (category == "all" || $0.category.rawValue == category) && $0.day.hasPrefix(today.prefix(7)) && $0.day <= today }.reduce(0) { $0 + $1.cents }
    let days = cal.range(of: .day, in: .month, for: now)!.count
    return BudgetUse(spent: spent, limit: limit, fraction: limit > 0 ? min(1, Double(spent) / Double(limit)) : 1, over: max(0, spent - limit),
        projected: d >= 3 ? Int((Double(spent) / Double(d) * Double(days)).rounded()) : nil)
}
/// "6,000.50" as cents, or nil when it isn't a limit a budget takes.
nonisolated func budgetLimit(_ text: String) -> Int? {
    let s = text.replacing(#/[\s,]/#, with: "")
    guard s.wholeMatch(of: #/(\d+\.?\d{0,2}|\.\d{1,2})/#) != nil, let n = Double(s.hasPrefix(".") ? "0" + s : s) else { return nil }
    let c = (n * 100).rounded()
    return c >= 1 && c <= 100_000_000_000 ? Int(c) : nil
}

/// A guess from the words, only until you pick one yourself.
nonisolated func guessCategory(_ text: String) -> Category? {
    let words: [(Category, [String])] = [
        (.groceries, ["grocer", "basket", "milk", "vegetable", "supermarket", "blinkit", "zepto"]),
        (.transport, ["cab", "uber", "ola", "taxi", "fuel", "petrol", "diesel", "flight", "train", "bus", "metro", "parking", "toll", "scooter"]),
        (.lodging, ["rent", "hotel", "villa", "airbnb", "hostel", "stay"]),
        (.utilities, ["electric", "wifi", "broadband", "internet", "water bill", "gas", "phone bill", "maid"]),
        (.entertainment, ["movie", "film", "ticket", "concert", "quiz", "game", "netflix", "trek"]),
        (.food, ["dinner", "lunch", "breakfast", "brunch", "coffee", "pizza", "restaurant", "swiggy", "zomato", "drinks", "beer", "tea", "snack", "food"]),
    ]
    let t = " " + text.lowercased()
    return words.first { $0.1.contains { t.contains(" " + $0) } }?.0
}
