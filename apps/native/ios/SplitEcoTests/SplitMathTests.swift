import Foundation
import Testing
@testable import SplitEco

nonisolated struct AmountTests {
    private func type(_ keys: String) -> String { keys.reduce("") { Amount.press(String($1), on: $0) } }

    @Test func sums() {
        #expect(Amount.cents("450+80") == 53000)
        #expect(Amount.cents("1200÷3") == 40000)
        #expect(Amount.cents("3×120−50") == 31000)
        #expect(Amount.cents("450+") == 45000)
        #expect(Amount.cents("5÷0") == 0)
        #expect(Amount.cents("10−20") == 0)
        #expect(Amount.cents("") == 0)
    }
    @Test func typing() {
        #expect(type("+5") == "5")
        #expect(type("5+×2") == "5×2")
        #expect(type("007") == "7")
        #expect(type(".5") == "0.5")
        #expect(type("1.234") == "1.23")
        #expect(type("1.2.3") == "1.23")
        #expect(type("12+.5") == "12+0.5")
    }
    @Test func text() {
        #expect(Amount.text(123450) == "1234.50")
        #expect(Amount.text(500) == "5")
        #expect(Amount.cents(Amount.text(105)) == 105)
    }
}

nonisolated struct DivisionTests {
    @Test func sharesSkipZero() {
        let d = Division(mode: .shares, people: ["a", "b", "c"], shares: ["b": "1", "a": "2", "c": "0"])
        #expect(d.parts(of: 100) == ["a": 67, "b": 33, "c": 0])
        #expect(d.inputs(total: 100).map(\.userId) == ["a", "b"])
    }
    @Test func saysWhatIsLeft() {
        let d = Division(mode: .exact, people: ["a", "b"], exact: ["a": "6", "b": "3"])
        #expect(d.problem(total: 1000, currency: "INR") == "₹1.00 left to split")
        #expect(d.problem(total: 900, currency: "INR") == nil)
        #expect(d.problem(total: 800, currency: "INR") == "₹1.00 too much")
        #expect(Division(mode: .percentage, people: ["a", "b"], percent: ["a": "60", "b": "30"]).problem(total: 1000, currency: "INR") == "10% left to split")
        #expect(Division(mode: .adjust, people: ["a", "b"], extra: ["a": "20"]).problem(total: 1000, currency: "INR") == "Extras are more than the total")
        #expect(Division(mode: .items, people: ["a"]).problem(total: 1000, currency: "INR") == "Add the items first")
    }
    /// An untouched stepper split always adds up, in every mode.
    @Test func defaultsAddUp() {
        for mode in SplitMode.allCases where mode != .items { for total in [1, 100, 1000, 99999] {
            let d = Division(mode: mode, people: ["c", "a", "b"])
            #expect(d.problem(total: total, currency: "INR") == nil, "\(mode) \(total)")
            #expect(d.parts(of: total).values.reduce(0, +) == total)
        } }
    }
}

/// The same worked examples the website passes (apps/native/shared/money-examples.json).
nonisolated struct SharedExamples {
    nonisolated struct Person: Decodable { var userId: String; var shares: Double?; var percentage: Double?; var exactCents: Int? }
    nonisolated struct File: Decodable {
        nonisolated struct A: Decodable { var text: String; var cents: Int }
        nonisolated struct S: Decodable { var total: Int; var method: String; var people: [Person]; var owed: [String: Int]? }
        nonisolated struct B: Decodable { var items: [BillItem]; var adjustments: [BillAdjustment]; var owed: [String: Int]; var subtotal: Int; var total: Int; var problems: Int }
        nonisolated struct V: Decodable { var range: String; var values: [Int] }
        nonisolated struct G: Decodable { var category: String; var spentCents: Int; var limitCents: Int; var fraction: Double; var overCents: Int; var projectedCents: Int? }
        nonisolated struct L: Decodable { var text: String; var cents: Int? }
        nonisolated struct R: Decodable { nonisolated struct Row: Decodable { var id: String; var cents: Int }; var other: String?; var rows: [Row] }
        var now: String; var amounts: [A]; var splits: [S]; var bills: [B]; var expenses: [Expense]; var series: [V]; var budgets: [G]; var limits: [L]; var breakdowns: [R]
    }
    let file: File
    init() throws {
        let url = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "shared/money-examples.json")
        file = try JSONDecoder().decode(File.self, from: Data(contentsOf: url))
    }
    @Test func amounts() { for a in file.amounts { #expect(Amount.cents(a.text) == a.cents, "\(a.text)") } }
    @Test func splits() throws {
        for s in file.splits {
            guard let owed = s.owed, let method = SplitMethod(rawValue: s.method), method != .itemized else { continue }
            let mode = try #require(SplitMode(rawValue: s.method))
            func map(_ f: (Person) -> String?) -> [String: String] { Dictionary(uniqueKeysWithValues: s.people.compactMap { p in f(p).map { (p.userId, $0) } }) }
            let d = Division(mode: mode, people: s.people.map(\.userId), exact: map { $0.exactCents.map(Amount.text) }, percent: map { $0.percentage.map { "\($0)" } }, shares: map { $0.shares.map { "\($0)" } })
            #expect(d.parts(of: s.total) == owed, "\(s.method) \(s.total)")
        }
    }
    @Test func bills() { for b in file.bills { #expect(itemize(b.items, b.adjustments, order: []) == Itemized(owed: b.owed, subtotal: b.subtotal, total: b.total, problems: b.problems)) } }
    /// No receipt: the items and tax are typed in, and the total they add up to is the expense's amount.
    @Test func typedBill() {
        let one = ItemShare()
        let d = Division(mode: .items, people: ["a", "b"], items: [BillItem(name: "Pizza", totalText: "300", shares: ["a": one, "b": one]), BillItem(name: "Beer", totalText: "150.50", shares: ["b": one])],
            adjustments: [BillAdjustment(mode: "pct", valueText: "10"), BillAdjustment(kind: "discount", label: "Discount", valueText: "50")])
        let bill = itemize(d.items, d.adjustments, order: d.people)
        #expect(bill.total == 44555)
        #expect(d.problem(total: bill.total, currency: "INR") == nil)
        #expect(d.inputs(total: bill.total).compactMap(\.exactCents).reduce(0, +) == bill.total)
    }
    /// Ben had two of the three slices; then Asha pays a fixed part and the others share the rest.
    @Test func differentSharesOfAnItem() {
        var pizza = BillItem(name: "Pizza", totalText: "300", shares: ["a": ItemShare(), "b": ItemShare().step(1, of: 30000).step(1, of: 30000)])
        #expect(pizza.uneven)
        #expect(Dictionary(uniqueKeysWithValues: pizza.amounts(order: ["a", "b"]).parts.map { ($0.0, $0.1) }) == ["a": 10000, "b": 20000])
        pizza.shares["a"] = ItemShare().measured("exact", now: 10000, of: 30000).set(60, of: 30000)
        pizza.shares["c"] = ItemShare()
        #expect(pizza.amounts(order: ["a", "b", "c"]).gap == 0)
        #expect(Dictionary(uniqueKeysWithValues: pizza.amounts(order: ["a", "b", "c"]).parts.map { ($0.0, $0.1) }) == ["a": 6000, "b": 16000, "c": 8000])
        pizza.shares = ["a": ItemShare(mode: "pct", value: 5000), "b": ItemShare(mode: "pct", value: 3000)]
        #expect(pizza.amounts(order: ["a", "b"]).gap == 6000)
        #expect(ItemShare(value: 500).step(-1, of: 100).value == 500)
        #expect(ItemShare(mode: "exact", value: 0).set(500, of: 30000).value == 30000)
    }
    @Test func spending() {
        let now = Day.date(file.now).addingTimeInterval(43200), rows = spendRows(file.expenses, me: "me", currency: "INR")
        for s in file.series { #expect(spendSeries(rows, range: SpendRange(rawValue: s.range)!, now: now).map(\.cents) == s.values, "\(s.range)") }
        for b in file.budgets {
            let u = budgetUse(rows, category: b.category, limit: b.limitCents, now: now)
            #expect(u.spent == b.spentCents && abs(u.fraction - b.fraction) < 1e-9 && u.over == b.overCents && u.projected == b.projectedCents, "\(b.category)")
        }
        for l in file.limits { #expect(budgetLimit(l.text) == l.cents, "\(l.text)") }
    }
    @Test func betweenTwo() {
        for b in file.breakdowns { for r in b.rows { if let e = file.expenses.first(where: { $0.id == r.id }) { #expect((b.other.map { e.between("me", $0) } ?? e.net(for: "me")) == r.cents) } } }
    }
}

nonisolated struct TintTests {
    /// Values from the web app's personTint, so a person keeps their colour across apps.
    @Test func tintsMatchTheWeb() {
        #expect(Tint.index("usr_asha") == 5)
        #expect(Tint.index("usr_01hzy3") == 3)
        #expect(Tint.index("frn_kabir") == 0)
        #expect(Tint.initials("Asha k. Rao") == "AR")
        #expect(Tint.initials("Dev (flat)") == "D")
    }
}
