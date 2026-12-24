import Foundation
import Testing
@testable import SplitEco

nonisolated struct EventTests {
    private func expense(_ cents: Int, _ currency: String, paid: String, _ shares: [String: Int]) -> Expense {
        let s = shares.map { "{\"userId\":\"\($0.key)\",\"owedCents\":\($0.value)}" }.joined(separator: ",")
        let json = "{\"id\":\"\(UUID())\",\"description\":\"x\",\"category\":\"general\",\"currency\":\"\(currency)\",\"amountCents\":\(cents),\"splitMethod\":\"equal\",\"paidByUserId\":\"\(paid)\",\"expenseDate\":\"2026-12-20\",\"createdBy\":\"a\",\"createdAt\":\"\",\"payers\":[{\"userId\":\"\(paid)\",\"paidCents\":\(cents)}],\"shares\":[\(s)]}"
        return try! JSONDecoder().decode(Expense.self, from: Data(json.utf8))
    }
    @Test func addsUpTheMainCurrencyOnly() {
        let t = EventTotals([expense(900, "INR", paid: "b", ["a": 300, "b": 300, "c": 300]), expense(600, "INR", paid: "a", ["a": 300, "b": 300]), expense(5000, "USD", paid: "a", ["a": 5000])], me: "a")
        #expect(t.currency == "INR" && t.total == 1500 && t.mixed)
        #expect(t.people.map(\.id) == ["a", "b", "c"])
        #expect(t.people.map(\.net) == [0, 300, -300])
        #expect(t.person("nobody").net == 0)
    }
    @Test func nothingYet() { let t = EventTotals([], me: "a"); #expect(t.currency == nil && t.people.isEmpty && !t.mixed) }
    @Test func pastOnceItsLastDayIsOver() {
        let e = GroupEvent(id: "e", name: "Goa", emoji: "🎉", startDate: "2026-12-20", endDate: "2026-12-24", expenseCount: 0)
        #expect(!e.isPast("2026-12-24") && e.isPast("2026-12-25"))
    }
}
