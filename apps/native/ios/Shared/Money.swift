import Foundation

nonisolated enum Currency {
    static let all = ["INR", "USD", "EUR", "GBP", "CAD", "AUD", "SGD", "AED"]
    static func symbol(_ code: String) -> String {
        ["INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "CAD": "CA$", "AUD": "A$", "SGD": "S$"][code] ?? code
    }
    /// Your saved choice, else the phone's region when we support it, else rupees.
    static var preferred: String {
        get {
            if let saved = UserDefaults.standard.string(forKey: "defaultCurrency"), all.contains(saved) { return saved }
            let local = Locale.current.currency?.identifier ?? ""
            return all.contains(local) ? local : "INR"
        }
        set { UserDefaults.standard.set(newValue, forKey: "defaultCurrency") }
    }
}

extension Int {
    /// Cents as money: "₹1,234.50". The sign is dropped; words and colour say which way it goes.
    nonisolated func money(_ currency: String) -> String {
        (Decimal(abs(self)) / 100).formatted(.currency(code: currency).presentation(.narrow).precision(.fractionLength(2)))
    }
    /// Whole units, for figures you read at a glance.
    nonisolated func moneyWhole(_ currency: String) -> String {
        (Decimal(abs(self)) / 100).formatted(.currency(code: currency).presentation(.narrow).precision(.fractionLength(0)))
    }
    /// Exactly what is owed or paid: paise whenever there are some.
    nonisolated func moneyExact(_ currency: String) -> String {
        (Decimal(abs(self)) / 100).formatted(.currency(code: currency).presentation(.narrow).precision(.fractionLength(abs(self) % 100 == 0 ? 0 : 2)))
    }
    /// For tight places: whole units, and paise only when there are some.
    nonisolated func moneyShort(_ currency: String) -> String {
        let whole = abs(self) % 100 == 0 || abs(self) >= 100_000
        return (Decimal(abs(self)) / 100).formatted(.currency(code: currency).presentation(.narrow).precision(.fractionLength(whole ? 0 : 2)))
    }
}

extension String {
    /// The server's sentences write amounts plainly ("₹15000.00"); this groups the digits and drops empty paise.
    nonisolated var tidyAmounts: String {
        replacing(#/([₹$€£¥])(\d+)\.(\d\d)\b/#) { m in
            let n = Int(m.2) ?? 0
            let code = Currency.all.first { Currency.symbol($0) == String(m.1) } ?? "INR"
            return (n * 100 + (Int(m.3) ?? 0)).moneyExact(code)
        }
    }
}

extension Array where Element == Money {
    /// The one to lead with: your own currency when it has a balance, else the largest.
    nonisolated var lead: Money? {
        let live = filter { $0.amountCents != 0 }
        return live.first { $0.currency == Currency.preferred } ?? live.max { abs($0.amountCents) < abs($1.amountCents) }
    }
}

nonisolated enum Day {
    static func iso(_ d: Date) -> String {
        let c = Calendar.current.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }
    static func date(_ iso: String) -> Date {
        let p = iso.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard p.count == 3 else { return .now }
        return Calendar.current.date(from: DateComponents(year: p[0], month: p[1], day: p[2])) ?? .now
    }
    static func instant(_ iso: String) -> Date {
        (try? Date(iso, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true))) ?? (try? Date(iso, strategy: .iso8601)) ?? date(iso)
    }
    /// "Tue 22 Dec", for day headings.
    static func heading(_ d: Date) -> String {
        let l = label(d)
        return l == "Today" || l == "Yesterday" ? l : d.formatted(.dateTime.weekday(.abbreviated)) + " " + l
    }
    static func label(_ d: Date) -> String {
        let cal = Calendar.current
        if cal.isDateInToday(d) { return "Today" }
        if cal.isDateInYesterday(d) { return "Yesterday" }
        let sameYear = cal.component(.year, from: d) == cal.component(.year, from: .now)
        return d.formatted(sameYear ? .dateTime.day().month(.abbreviated) : .dateTime.day().month(.abbreviated).year())
    }
}
