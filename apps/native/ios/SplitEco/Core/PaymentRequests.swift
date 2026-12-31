import Foundation

// Asking someone without an account to pay, or telling them you have (lib/payment-request.ts, payment-card.ts, remind-everyone.ts).
// The server makes the link; the words and sums here are the website's own, held to apps/native/shared/payment-card.json.

/// How the balance between the two of you adds up, from your side: `balance = lent - borrowed - settled + evened`.
nonisolated struct PairSum: Codable, Hashable, Sendable {
    var currency: String
    /// Above zero when they owe you.
    var balanceCents: Int
    var lentCents: Int
    var borrowedCents: Int
    /// What they have paid you back, less what you paid them.
    var settledCents: Int
    /// What was evened out through other people in a group.
    var evenedCents: Int
    var expenseCount: Int
    var expenseTotalCents: Int
    var groups: [String]
    var withoutGroup: Bool
}
/// A card you shared with someone who hasn't joined.
nonisolated struct PaymentRequest: Codable, Hashable, Identifiable, Sendable {
    enum Kind: String, Codable, Sendable { case ask, sent }
    var id: String
    /// The secret in the link.
    var code: String
    var personUserId: String
    var kind: Kind
    var currency: String
    var amountCents: Int
    /// sent, opened, said_paid, confirmed or cancelled.
    var state: String
    var saidCents: Int?
    var createdAt: String
    /// The same as `createdAt` until the link is shared again.
    var sharedAt: String
    var openedAt: String?
    var notYetAt: String?
    var link: URL { URL(string: "https://spliteco.app/pay/\(code)")! }
}

nonisolated func firstName(_ name: String) -> String { name.split(whereSeparator: \.isWhitespace).first.map(String.init) ?? name }

nonisolated struct SumLine: Hashable, Sendable {
    var label: String
    /// Below zero for what comes off.
    var cents: Int
    /// Whether it says "+" when it is added: the first line and the totals stand on their own.
    var signed = false
    /// The last line: what the card is for.
    var total = false
    func value(_ currency: String) -> String { "\(cents < 0 ? "− " : signed ? "+ " : "")\(cents.money(currency))" }
}
/// How the amount adds up, line by line. What was evened out through others in a group has a line of its own, and so does the whole
/// when the card asks for part of it.
nonisolated func sumLines(_ kind: PaymentRequest.Kind, cents: Int, _ sum: PairSum, from: String, to: String) -> [SumLine] {
    let a = firstName(from), b = firstName(to), dir = kind == .ask ? 1 : -1
    var lines: [SumLine] = []
    func add(_ label: String, _ c: Int) { if c != 0 { lines.append(SumLine(label: label, cents: c, signed: c > 0 && !lines.isEmpty)) } }
    let mine = ("\(a) paid for \(b)", dir * sum.lentCents), theirs = ("\(b) paid for \(a)", -dir * sum.borrowedCents)
    for l in kind == .ask ? [mine, theirs] : [theirs, mine] { add(l.0, l.1) }
    // Paid by whoever owes now: it comes off. Paid the other way: it adds to what is owed.
    let paid = -dir * sum.settledCents
    add(paid < 0 ? "Already settled" : kind == .ask ? "\(a) already paid \(b)" : "\(b) already paid \(a)", paid)
    add("Evened out with the group", dir * sum.evenedCents)
    let balance = dir * sum.balanceCents
    if balance > 0, balance != cents { lines.append(SumLine(label: kind == .ask ? "\(b) owes in all" : "\(a) owes \(b) in all", cents: balance)) }
    lines.append(SumLine(label: kind == .ask ? "\(b) pays \(a)" : "\(a) sent \(b)", cents: cents, total: true))
    return lines
}
nonisolated func countExpenses(_ n: Int) -> String { "\(n) expense\(n == 1 ? "" : "s")" }

/// What a UPI app reads from the code on the card. Never opened as a link: payment apps refuse links that pay a person.
nonisolated func upiCode(_ upi: String, name: String, cents: Int) -> String {
    let plain = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789*-._@")
    func q(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: plain) ?? "" }
    return "upi://pay?pa=\(q(upi))&pn=\(q(String(name.prefix(40))))&am=\(cents / 100).\(cents % 100 < 10 ? "0" : "")\(cents % 100)&cu=INR&tn=SplitEco"
}
nonisolated func isUpi(_ s: String) -> Bool { s.wholeMatch(of: #/[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}/#) != nil }

/// The words that go with the picture, before the link.
nonisolated func shareWords(_ kind: PaymentRequest.Kind, _ amount: String, to: String) -> String {
    kind == .ask ? "Hi \(firstName(to)), this is \(amount) between us. The details are here:" : "Hi \(firstName(to)), I’ve sent you \(amount). Can you confirm it here?"
}
/// Cents from what somebody typed ("1,200.50"), or nil when it isn't an amount.
nonisolated func typedAmount(_ text: String) -> Int? {
    let t = text.replacing(#/[,\s₹]/#, with: "")
    guard let m = t.wholeMatch(of: #/(\d{1,9})(?:\.(\d{0,2}))?/#), let whole = Int(m.1) else { return nil }
    let part = String(m.2 ?? ""), cents = whole * 100 + (Int(part.padding(toLength: 2, withPad: "0", startingAt: 0)) ?? 0)
    return cents > 0 ? cents : nil
}
nonisolated extension PaymentRequest {
    /// What its panel on their page says: a headline, and where it stands.
    func words(_ name: String) -> (title: String, text: String) {
        let who = firstName(name), money = (saidCents ?? amountCents).moneyExact(currency)
        if state == "said_paid" { return ("\(who) says they've paid \(money)", "Check your bank or UPI app first. Did it arrive?") }
        let seen = openedAt == nil ? "Not opened yet." : "\(who) has opened it."
        if kind == .ask { return ("Request for \(money) shared", notYetAt == nil ? seen : "You said the money hadn't come. \(who) can see that on the link.") }
        return ("Told \(who) you sent \(money)", notYetAt == nil ? "\(seen) It clears when they confirm." : "\(who) says it hasn't arrived yet. Check the payment in your bank or UPI app.")
    }
}

// MARK: Remind everyone

/// Someone who owes you in a group.
nonisolated struct Ower: Hashable, Identifiable, Sendable {
    var id: String
    var name: String
    /// What they owe you in this group: the largest first, one for each currency.
    var owes: [Money]
    /// Has an account, so a reminder reaches them in SplitEco.
    var joined: Bool
    /// What a card would ask for. It shows everything between the two of you, so it is nil when your other groups cancel this out.
    var ask: Money?
}
/// Only people who pay you in the group's payments, so it always agrees with its Balances. `youOwe` are those you pay instead.
nonisolated func owers(_ transfers: [Transfer], me: String, name: (String) -> String, overall: (String) -> [Money]?) -> (owers: [Ower], youOwe: [String]) {
    var by: [String: [Money]] = [:], order: [String] = [], youOwe: [String] = []
    for t in transfers where t.amountCents > 0 {
        if t.toUserId == me {
            if by[t.fromUserId] == nil { order.append(t.fromUserId) }
            var l = by[t.fromUserId] ?? []
            if let i = l.firstIndex(where: { $0.currency == t.currency }) { l[i].amountCents += t.amountCents } else { l.append(Money(currency: t.currency, amountCents: t.amountCents)) }
            by[t.fromUserId] = l
        } else if t.fromUserId == me, !youOwe.contains(t.toUserId) { youOwe.append(t.toUserId) }
    }
    let all = order.map { id in
        let owes = (by[id] ?? []).sorted { $0.amountCents > $1.amountCents }, total = overall(id)
        return Ower(id: id, name: name(id), owes: owes, joined: !id.hasPrefix("frn_"), ask: total.map { all in owes.first { m in all.contains { $0.currency == m.currency && $0.amountCents > 0 } } } ?? owes.first)
    }
    // People a tap reaches come first, then the ones you send a card to.
    return (all.sorted { $0.joined != $1.joined ? $0.joined : $0.name.localizedStandardCompare($1.name) == .orderedAscending }, youOwe.filter { by[$0] == nil }.map(name))
}
/// "Asha", "Asha and Ben", "Asha, Ben and Meera", "Asha, Ben and 3 others".
nonisolated func nameList(_ names: [String]) -> String { names.count <= 3 ? andList(names) : "\(names.prefix(2).joined(separator: ", ")) and \(names.count - 2) others" }

// MARK: The server's side

extension Store {
    func fetchRequests() async throws {
        nonisolated struct R: Decodable, Sendable { var requests: [PaymentRequest] }
        let r: R = try await api.get("/splits/payment-requests")
        requests = r.requests
    }
    /// One for each currency that isn't settled.
    func sums(with person: String) async throws -> [PairSum] {
        nonisolated struct R: Decodable, Sendable { var sums: [PairSum] }
        let r: R = try await api.get("/splits/payment-requests/sums", ["person": person])
        return r.sums
    }
    private nonisolated struct One: Decodable, Sendable { var request: PaymentRequest }
    /// Safe to repeat: the server keeps one open request for a person and currency, and changes its amount.
    func ask(_ person: String, cents: Int, currency: String) async throws -> PaymentRequest {
        nonisolated struct Body: Encodable, Sendable { var personUserId: String; var currency: String; var amountCents: Int }
        let r: One = try await api.send("POST", "/splits/payment-requests", body: Body(personUserId: person, currency: currency, amountCents: cents))
        put(r.request)
        return r.request
    }
    func stop(_ r: PaymentRequest) async throws { try await api.delete("/splits/payment-requests/\(r.id)"); requests.removeAll { $0.id == r.id } }
    /// "Yes, it came": what it recorded, or nil when it had been settled another way.
    func confirm(_ r: PaymentRequest) async throws -> Settlement? {
        nonisolated struct R: Decodable, Sendable { var settlement: Settlement? }
        let done: R = try await api.send("POST", "/splits/payment-requests/\(r.id)/confirm", body: [String: String]())
        requests.removeAll { $0.id == r.id }
        await refresh()
        return done.settlement
    }
    func notYet(_ r: PaymentRequest) async throws { let now: One = try await api.send("POST", "/splits/payment-requests/\(r.id)/not-yet", body: [String: String]()); put(now.request) }
    private func put(_ r: PaymentRequest) { requests = requests.filter { $0.id != r.id } + [r] }

    /// Who owes you in a group, and who you owe there.
    func owers(in group: String) -> (owers: [Ower], youOwe: [String]) {
        SplitEco.owers(transfers[group] ?? [], me: myId, name: name) { id in people.first { $0.userId == id }?.netBalances }
    }
    enum Reminded { case sent, already, off, failed }
    func remind(_ o: Ower, group: String) async -> Reminded {
        guard let m = o.owes.first else { return .failed }
        // One reminder an hour, so the other currencies go in the same one.
        let rest = o.owes.dropFirst().map { $0.amountCents.moneyExact($0.currency) }
        do { return try await remind(o.id, cents: m.amountCents, currency: m.currency, group: group, note: rest.isEmpty ? nil : "Also \(andList(rest))") ? .sent : .off }
        catch { return error.localizedDescription.localizedCaseInsensitiveContains("last hour") ? .already : .failed }
    }
}
