import Testing
@testable import SplitEco

struct ContactsTests {
    @Test func numbersFollowTheServersRule() {
        #expect(Phone.e164("98765 43210") == "+919876543210")
        #expect(Phone.e164("\u{202a}098765\u{a0}43210\u{202c}") == "+919876543210")
        #expect(Phone.e164("919876543210") == "+919876543210")
        #expect(Phone.e164("0044 (20) 7946-0958") == "+442079460958")
        #expect(Phone.e164("+1 (415) 555-0100") == "+14155550100")
        for bad in ["", "+", "112", "+0123456789", "98765x43210", "+1234567"] { #expect(Phone.e164(bad) == nil, "\(bad)") }
    }
    @Test func theScrambleIsPlainSHA256() { #expect(Phone.hash("+919876543210") == "f3a47ce5ce3d4ca8ad15225a245b2759022f79489f5c62719b8c9490f7aab90e") }
    @Test func peopleOnSplitEcoComeOutOnceWithTheirOwnName() {
        let a = "+919876543210", b = "+919876543211"
        let people = [FoundContacts.Person(name: "Mum", numbers: ["+911111111111", a]), .init(name: "Mum work", numbers: [a]), .init(name: "Zed", numbers: [b]), .init(name: "Ali", numbers: [b])]
        let f = FoundContacts(people, matches: [.init(hash: Phone.hash(a), userId: "usr_1", displayName: "Leela")])
        #expect(f.onSplitEco.map(\.name) == ["Leela"])
        #expect(f.onSplitEco.first?.contact == "Mum")
        #expect(f.others.map(\.name) == ["Ali", "Zed"])
        #expect(FoundContacts.hashes(people).count == 3)
    }
    @Test func aBlankNameFallsBackToYours() {
        let f = FoundContacts([.init(name: "Mum", numbers: ["+919876543210"])], matches: [.init(hash: Phone.hash("+919876543210"), userId: "usr_1", displayName: " ")])
        #expect(f.onSplitEco.first?.name == "Mum")
    }
}
