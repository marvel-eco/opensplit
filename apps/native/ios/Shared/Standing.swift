import Foundation

/// What the home-screen widget shows, left for it by the app in the App Group they share.
nonisolated struct Standing: Codable, Equatable, Sendable {
    var balances: [Money]
    /// Your own currency, which leads when you have several.
    var currency: String
    var org: String
    var savedAt = Date.now

    static let group = Bundle.main.object(forInfoDictionaryKey: "AppGroup") as? String ?? ""
    private static var box: UserDefaults? { UserDefaults(suiteName: group) }
    static var saved: Standing? {
        get { box?.data(forKey: "standing").flatMap { try? JSONDecoder().decode(Standing.self, from: $0) } }
        set { box?.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: "standing") }
    }

    func says(_ other: Standing?) -> Bool { balances == other?.balances && currency == other?.currency && org == other?.org }

    struct Line: Hashable, Sendable { var label: String; var amount: String; var cents: Int }
    /// The balance to lead with, then the others, largest first. Empty when you're settled up.
    var lines: [Line] {
        let live = balances.filter { $0.amountCents != 0 }.sorted { a, b in
            (a.currency == currency) != (b.currency == currency) ? a.currency == currency : abs(a.amountCents) > abs(b.amountCents)
        }
        return live.map { Line(label: $0.amountCents > 0 ? "You are owed" : "You owe", amount: $0.amountCents.moneyExact($0.currency), cents: $0.amountCents) }
    }
}
