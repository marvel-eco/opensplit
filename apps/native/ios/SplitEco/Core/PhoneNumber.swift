import Foundation

/// Countries for the number you sign in with, and how what you type becomes +country and digits. The web's `phone-countries.ts`, with the same answers.
nonisolated struct Country: Hashable, Identifiable, Sendable {
    var iso: String, name: String, dial: String
    var id: String { iso }
    var flag: String { String(String.UnicodeScalarView(iso.unicodeScalars.compactMap { Unicode.Scalar(0x1F1A5 + $0.value) })) }

    // India first: UPI is the app's home ground, and a phone's language says little about its SIM.
    static let all: [Country] = """
        IN India 91|AU Australia 61|BH Bahrain 973|BD Bangladesh 880|CA Canada 1|FR France 33|DE Germany 49|HK Hong Kong 852|ID Indonesia 62|IE Ireland 353|IT Italy 39|JP Japan 81|KW Kuwait 965|MY Malaysia 60|NP Nepal 977|NL Netherlands 31|NZ New Zealand 64|OM Oman 968|PH Philippines 63|QA Qatar 974|SA Saudi Arabia 966|SG Singapore 65|ZA South Africa 27|ES Spain 34|LK Sri Lanka 94|SE Sweden 46|CH Switzerland 41|TH Thailand 66|AE United Arab Emirates 971|GB United Kingdom 44|US United States 1
        """.split(separator: "|").map { line in
            let words = line.split(separator: " ").map(String.init)
            return Country(iso: words[0], name: words.dropFirst().dropLast().joined(separator: " "), dial: words[words.count - 1])
        }
    static func of(_ iso: String) -> Country { all.first { $0.iso == iso } ?? all[0] }

    private static func strip(_ typed: String) -> String {
        let marks = "-().\u{2010}\u{2011}\u{2013}".unicodeScalars
        let s = String(String.UnicodeScalarView(typed.unicodeScalars.filter { !marks.contains($0) && !$0.properties.isWhitespace && $0.properties.generalCategory != .format }))
        return s.hasPrefix("00") ? "+" + s.dropFirst(2) : s
    }
    /// Nil while it can't be a number. One typed with its own +code wins over the chosen country.
    static func e164(_ iso: String, _ typed: String) -> String? {
        let s = strip(typed)
        if s.hasPrefix("+") { return s.wholeMatch(of: #/\+[1-9][0-9]{7,14}/#) == nil ? nil : s }
        guard !s.isEmpty, s.utf8.allSatisfy({ (48...57).contains($0) }) else { return nil }
        let dial = of(iso).dial
        var n = s.hasPrefix("0") ? String(s.dropFirst()) : s
        if dial == "91" || dial == "1" {
            if n.count == 10 + dial.count, n.hasPrefix(dial) { n = String(n.dropFirst(dial.count)) }
            if n.count != 10 { return nil }
        }
        let whole = "+\(dial)\(n)"
        return n.count >= 6 && whole.count <= 16 ? whole : nil
    }
    /// A pasted or filled-in "+91 98765 43210", as its country and the rest.
    static func split(_ typed: String, current: String) -> (iso: String, rest: String)? {
        let s = strip(typed)
        guard s.wholeMatch(of: #/\+[0-9]{8,}/#) != nil else { return nil }
        let hits = all.filter { s.hasPrefix("+" + $0.dial) }
        guard let longest = hits.map(\.dial.count).max() else { return nil }
        let best = hits.filter { $0.dial.count == longest }
        let c = best.first { $0.iso == current } ?? best[0]
        return (c.iso, String(s.dropFirst(c.dial.count + 1)))
    }
    /// Your own number in full, so you can spot a typo.
    static func pretty(_ e164: String) -> String {
        if let m = e164.wholeMatch(of: #/\+91([0-9]{5})([0-9]{5})/#) { return "+91 \(m.1) \(m.2)" }
        guard let c = all.filter({ e164.hasPrefix("+" + $0.dial) }).max(by: { $0.dial.count < $1.dial.count }) else { return e164 }
        return "+\(c.dial) \(e164.dropFirst(c.dial.count + 1))"
    }
}
