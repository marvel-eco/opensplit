import Foundation
import Testing
@testable import SplitEco

/// apps/native/shared/payment-card.json, made with the website's own code.
nonisolated struct PaymentRequestTests {
    private struct Shared: Decodable {
        struct Line: Decodable { var label: String; var sign: String; var cents: Int; var total: Bool }
        struct Card: Decodable { var kind: PaymentRequest.Kind; var amountCents: Int; var sum: PairSum; var lines: [Line]; var expenses: String }
        struct Words: Decodable { var ask: String; var sent: String }
        struct Upi: Decodable { var upiId: String; var name: String; var amountCents: Int; var link: String }
        struct Typed: Decodable { var text: String; var cents: Int? }
        struct Person: Decodable { var userId: String; var name: String; var owes: [Money]; var joined: Bool; var ask: Money? }
        struct Group: Decodable { var transfers: [Transfer]; var overall: [String: [Money]]; var owers: [Person]; var youOwe: [String] }
        var from: String, to: String, names: [String: String], cards: [Card], words: Words, upi: [Upi], amounts: [Typed], groups: [Group], lists: [String]
    }
    private let all: Shared
    init() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "shared/payment-card.json")
        all = try JSONDecoder().decode(Shared.self, from: Data(contentsOf: file))
    }

    @Test func theCalculation() {
        #expect(all.cards.count >= 8)
        for (n, c) in all.cards.enumerated() {
            let got: [String] = sumLines(c.kind, cents: c.amountCents, c.sum, from: all.from, to: all.to).map { l in "\(l.label)|\(l.cents < 0 ? "-" : l.signed ? "+" : "")|\(abs(l.cents))|\(l.total)" }
            let want: [String] = c.lines.map { "\($0.label)|\($0.sign)|\($0.cents)|\($0.total)" }
            #expect(got == want, "\(n)")
            #expect(countExpenses(c.sum.expenseCount) == c.expenses, "\(n)")
        }
    }
    @Test func theWords() {
        #expect(shareWords(.ask, "{amount}", to: all.to) == all.words.ask)
        #expect(shareWords(.sent, "{amount}", to: all.to) == all.words.sent)
    }
    @Test func theCodeToScan() { for u in all.upi { #expect(upiCode(u.upiId, name: u.name, cents: u.amountCents) == u.link) } }
    @Test func amountsAsPeopleTypeThem() { for a in all.amounts { #expect(typedAmount(a.text) == a.cents, "\(a.text)") } }
    @Test func onlyPeopleWhoOweYou() {
        for (n, g) in all.groups.enumerated() {
            let got = owers(g.transfers, me: "me", name: { all.names[$0] ?? "Someone" }, overall: { g.overall[$0] })
            let want: [Ower] = g.owers.map { Ower(id: $0.userId, name: $0.name, owes: $0.owes, joined: $0.joined, ask: $0.ask) }
            #expect(got.owers == want, "\(n)")
            #expect(got.youOwe == g.youOwe, "\(n)")
        }
        let people = ["Asha", "Ben", "Meera", "Dev", "Zed"], lists: [String] = (1...5).map { nameList(Array(people.prefix($0))) }
        #expect(lists == all.lists)
    }
    @Test func whereARequestStands() {
        var r = PaymentRequest(id: "1", code: "c", personUserId: "frn_d", kind: .ask, currency: "INR", amountCents: 93_300, state: "sent", createdAt: "", sharedAt: "")
        #expect(r.words("Dev Rao").text == "Not opened yet.")
        r.openedAt = "now"
        #expect(r.words("Dev Rao").text == "Dev has opened it.")
        r.state = "said_paid"; r.saidCents = 50_000
        #expect(r.words("Dev Rao").title == "Dev says they've paid \(50_000.moneyExact("INR"))")
        #expect(r.link.absoluteString == "https://spliteco.app/pay/c")
    }
    /// The picture comes out 1080 pixels wide, with and without a way to pay.
    @MainActor @Test func thePicture() throws {
        for upi in ["nila@okhdfcbank", nil] {
            let c = all.cards[0], image = try #require(RequestCard(kind: c.kind, cents: c.amountCents, sum: c.sum, from: all.from, to: all.to, upi: upi, at: .now).picture())
            #expect(image.size.width * image.scale == 1080)
            #expect(image.size.height > (upi == nil ? 250 : 380))
        }
    }
}
