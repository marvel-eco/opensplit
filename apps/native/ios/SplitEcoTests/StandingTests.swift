import Foundation
import Testing
@testable import SplitEco

struct StandingTests {
    private func lines(_ b: [Money]) -> [Standing.Line] { Standing(balances: b, currency: "INR", org: "o").lines }

    @Test func leadsWithYourOwnCurrency() {
        let l = lines([Money(currency: "USD", amountCents: 900_000), Money(currency: "EUR", amountCents: 0), Money(currency: "INR", amountCents: -908_500)])
        #expect(l.map(\.label) == ["You owe", "You are owed"])
        #expect(l.first?.cents == -908_500)
        #expect(l.first?.amount.contains("₹") == true)
    }
    @Test func nothingOwedHasNoLines() { #expect(lines([Money(currency: "INR", amountCents: 0)]).isEmpty) }
    @Test func onlyANewFigureRedrawsTheWidget() {
        let a = Standing(balances: [], currency: "INR", org: "o", savedAt: .distantPast)
        #expect(Standing(balances: [], currency: "INR", org: "o").says(a))
        #expect(!Standing(balances: [Money(currency: "INR", amountCents: 1)], currency: "INR", org: "o").says(a))
        #expect(!a.says(nil))
    }
}
