import Foundation
import Testing
@testable import SplitEco

/// apps/native/shared/instant-balances.json, worked out by the server's own sums.
nonisolated struct InstantBalancesTests {
    private struct Examples: Decodable {
        struct Ledger: Decodable { var simplifyDebts: Bool; var members: [GroupBalances.Sum]; var transfers: [Transfer] }
        struct Before: Decodable { var nets: [Net]; var overallBalances: [Money]; var friends: [String]; var group: [Money]; var ledger: Ledger }
        struct Spent: Decodable { var id: String; var groupId: String?; var currency: String; var amountCents: Int; var payers: [Payer]; var shares: [Share] }
        struct After: Decodable { var overallBalances: [Money]; var friends: [String: [Money]]; var group: [Money]; var transfers: [Transfer] }
        struct Case: Decodable { var before: Before; var waiting: [Spent]; var after: After }
        var me: String, cases: [Case]
    }
    private let all: Examples
    init() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "shared/instant-balances.json")
        all = try JSONDecoder().decode(Examples.self, from: Data(contentsOf: file))
    }
    private func expense(_ s: Examples.Spent, open: Bool = false) -> Expense {
        Expense(id: s.id, groupId: s.groupId, description: "", category: .general, currency: s.currency, amountCents: s.amountCents, splitMethod: .equal, paidByUserId: all.me, expenseDate: "2026-12-20", status: open ? "open" : nil,
            createdBy: all.me, createdAt: "", payers: s.payers, shares: s.shares)
    }
    private func balances(_ overall: [Money], friends: [Friend], group: [Money] = [], nets: [Net]? = nil) -> Balances {
        Balances(overallBalances: overall, youOwe: [], youAreOwed: [], friends: friends, groups: [GroupSummary(groupId: "g", name: "G", actorBalances: group, totalSpent: [])], nets: nets)
    }

    @Test func whatTheServerSaysAMomentLater() {
        #expect(all.cases.count >= 8)
        for (n, c) in all.cases.enumerated() {
            let new = c.waiting.map { Entered(e: expense($0)) }
            let start = balances(c.before.overallBalances, friends: c.before.friends.map { Friend(userId: $0, displayName: $0) }, group: c.before.group, nets: c.before.nets)
            let got = start.with(new, me: all.me)
            #expect(got.overallBalances == c.after.overallBalances, "\(n)")
            #expect(got.groups[0].actorBalances == c.after.group, "\(n)")
            let friends: [String: [Money]] = Dictionary(uniqueKeysWithValues: got.friends.map { ($0.userId, $0.netBalances ?? []) })
            #expect(friends == c.after.friends, "\(n)")
            let ledger = GroupBalances(transfers: c.before.ledger.transfers, members: c.before.ledger.members, simplifyDebts: c.before.ledger.simplifyDebts)
            let transfers: Set<Transfer> = Set(ledger.with(new.filter { $0.e.groupId == "g" }).transfers), owed: Set<Transfer> = Set(c.after.transfers)
            #expect(transfers == owed, "\(n)")
            // Taking the same splits out again is where it started: that is how a change replaces the old version.
            let back = got.with(new.map { Entered(e: $0.e, out: true) }, me: all.me)
            let overall: Set<Money> = Set(back.overallBalances), before: Set<Money> = Set(start.overallBalances), nets: Set<Net> = Set(back.nets ?? []), first: Set<Net> = Set(start.nets ?? [])
            #expect(overall == before, "\(n)"); #expect(nets == first, "\(n)")
        }
    }
    @Test func nothingIsGuessed() {
        let old = balances([], friends: [Friend(userId: "asha", displayName: "Asha", netBalances: [Money(currency: "INR", amountCents: 5)])])
        // Without everyone's sums a person's amount stays.
        let got = old.with([Entered(e: expense(all.cases[0].waiting[0]))], me: all.me)
        #expect(got.friends == old.friends)
        // An open split counts for nothing yet.
        let open = old.with([Entered(e: expense(all.cases[0].waiting[0], open: true))], me: all.me)
        #expect(open == old)
    }
}
