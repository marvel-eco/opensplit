import Contacts
import CryptoKit
import Foundation

nonisolated enum Phone {
    /// A number as +country and digits, or nil when it can't be one. The same rule as the server's: a bare
    /// ten-digit number is taken as Indian.
    static func e164(_ typed: String, country: String = "91") -> String? {
        // Contacts can hold invisible marks and odd spaces and dashes.
        var s = String(String.UnicodeScalarView(typed.unicodeScalars.filter { !"-().\u{2010}\u{2011}\u{2013}".unicodeScalars.contains($0) && !$0.properties.isWhitespace && $0.properties.generalCategory != .format }))
        if s.hasPrefix("00") { s = "+" + s.dropFirst(2) }
        let digits = s.hasPrefix("+") ? String(s.dropFirst()) : s
        guard !digits.isEmpty, digits.utf8.allSatisfy({ (48...57).contains($0) }) else { return nil }
        if s.hasPrefix("+") { return (8...15).contains(digits.count) && digits.first != "0" ? s : nil }
        if s.count == 11, s.hasPrefix("0") { s.removeFirst() }
        if s.count == 10 { return "+\(country)\(s)" }
        return s.count == 12 && s.hasPrefix(country) ? "+" + s : nil
    }
    static func hash(_ e164: String) -> String { SHA256.hash(data: Data(e164.utf8)).map { String(format: "%02x", $0) }.joined() }
}

/// Someone from your contacts. With a userId they are on SplitEco, or already one of your friends.
nonisolated struct ContactPick: Identifiable, Hashable, Sendable {
    var userId: String?
    var name: String
    /// Your own name for them.
    var contact: String
    var number: String
    var avatarUrl: String?
    var id: String { userId ?? "\(contact)|\(number)" }
}

/// "Who in my contacts is on SplitEco?" Numbers are scrambled here, and only that reaches the server.
nonisolated struct FoundContacts: Sendable {
    struct Person: Hashable, Sendable { var name: String; var numbers: [String] }
    struct Match: Decodable, Sendable { var hash: String; var userId: String; var displayName: String?; var avatarUrl: String? }
    static let most = 3000

    var onSplitEco: [ContactPick] = []
    var others: [ContactPick] = []

    init(_ people: [Person], matches: [Match]) {
        let found = Dictionary(matches.map { ($0.hash, $0) }, uniquingKeysWith: { a, _ in a })
        var seen: Set<String> = []
        for p in people {
            guard let first = p.numbers.first else { continue }
            guard let (n, m) = p.numbers.lazy.compactMap({ n in found[Phone.hash(n)].map { (n, $0) } }).first else {
                others.append(ContactPick(name: p.name, contact: p.name, number: first)); continue
            }
            guard seen.insert(m.userId).inserted else { continue }
            let own = m.displayName?.trimmingCharacters(in: .whitespaces) ?? ""
            onSplitEco.append(ContactPick(userId: m.userId, name: own.isEmpty ? p.name : own, contact: p.name, number: n, avatarUrl: m.avatarUrl))
        }
        var once: Set<String> = []
        others = others.filter { once.insert($0.id).inserted }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        onSplitEco.sort { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    static func hashes(_ people: [Person]) -> [String] {
        var seen: Set<String> = []
        return Array(people.flatMap(\.numbers).filter { seen.insert($0).inserted }.prefix(most).map(Phone.hash))
    }

    @concurrent static func read() async throws -> [Person] {
        let keys = [CNContactFormatter.descriptorForRequiredKeys(for: .fullName), CNContactPhoneNumbersKey as CNKeyDescriptor]
        var out: [Person] = []
        try CNContactStore().enumerateContacts(with: CNContactFetchRequest(keysToFetch: keys)) { c, _ in
            let name = (CNContactFormatter.string(from: c, style: .fullName) ?? "").trimmingCharacters(in: .whitespaces)
            var seen: Set<String> = []
            let numbers = c.phoneNumbers.compactMap { Phone.e164($0.value.stringValue) }.filter { seen.insert($0).inserted }
            if !name.isEmpty, !numbers.isEmpty { out.append(Person(name: String(name.prefix(80)), numbers: numbers)) }
        }
        return out
    }
}
