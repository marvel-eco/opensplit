import Foundation
import Testing
@testable import SplitEco

/// The cases of tests/web-console-next/src/person-page.test.ts, so both answer alike.
nonisolated struct PersonPageTests {
    private func expense(_ payer: String, _ owes: KeyValuePairs<String, Int>, group: String? = nil, status: String? = nil, currency: String = "INR") -> Expense {
        let total = owes.reduce(0) { $0 + $1.value }
        return Expense(id: "e", groupId: group, description: "Dinner", category: .food, currency: currency, amountCents: total, splitMethod: .equal, paidByUserId: payer, expenseDate: "2026-12-20", status: status,
            createdBy: payer, createdAt: "2026-12-20T10:00:00Z", payers: [Payer(userId: payer, paidCents: total)], shares: owes.map { Share(userId: $0.key, owedCents: $0.value) })
    }
    private func payment(_ from: String, _ to: String, _ cents: Int, group: String? = nil) -> Settlement {
        Settlement(id: "p", groupId: group, fromUserId: from, toUserId: to, currency: "INR", amountCents: cents, paymentMethod: "upi", settledAt: "2026-12-21T10:00:00Z")
    }
    private var three: Expense { expense("me", ["me": 300, "asha": 300, "ben": 300]) }

    @Test func onlyWhatYouAreBothIn() {
        func both(_ e: Expense) -> Bool { e.has("me") && e.has("asha") }
        #expect(both(three)); #expect(!three.has("chitra"))
        #expect(!both(expense("ben", ["asha": 900]))); #expect(both(expense("me", ["asha": 900])))
        #expect(payment("asha", "me", 1).isBetween("me", "asha")); #expect(payment("me", "asha", 1).isBetween("me", "asha")); #expect(!payment("asha", "ben", 1).isBetween("me", "asha"))
    }
    @Test func addsUpWhatHasNoGroup() {
        #expect(withoutGroup([three], [], me: "me", other: "asha") == ["INR": 300])
        #expect(withoutGroup([three], [payment("asha", "me", 100)], me: "me", other: "asha") == ["INR": 200])
        #expect(withoutGroup([expense("asha", ["me": 300, "asha": 300]), expense("me", ["asha": 200], currency: "EUR")], [], me: "me", other: "asha") == ["INR": -300, "EUR": 200])
    }
    @Test func leavesOutGroupsOpenSplitsAndOthers() {
        #expect(withoutGroup([expense("me", ["asha": 300], group: "g"), expense("me", ["asha": 300], status: "open")], [payment("asha", "me", 100, group: "g"), payment("ben", "me", 100)], me: "me", other: "asha").isEmpty)
        #expect(withoutGroup([three], [payment("asha", "me", 300)], me: "me", other: "asha").isEmpty)
    }
    @Test func saysWhoItIsWith() { #expect([["Asha"], ["Asha", "Ben"], ["Asha", "Ben", "Meera"]].map(withNames) == ["Asha", "Asha and Ben", "Asha and 2 others"]) }
}
