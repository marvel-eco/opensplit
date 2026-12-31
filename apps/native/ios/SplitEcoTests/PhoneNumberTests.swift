import Testing
@testable import SplitEco

/// The same cases as the web's phone-countries.test.ts.
nonisolated struct PhoneNumberTests {
    @Test func typedNumbersBecomeInternationalOnes() {
        let good: [(String, String, String)] = [
            ("IN", "98765 43210", "+919876543210"), ("IN", "098765-43210", "+919876543210"), ("IN", "919876543210", "+919876543210"),
            ("AE", "050 123 4567", "+971501234567"), ("SG", "9123 4567", "+6591234567"), ("GB", "07700 900123", "+447700900123"),
            ("US", "(415) 555-0100", "+14155550100"), ("IN", "+44 7700 900123", "+447700900123"), ("IN", "0044 7700 900123", "+447700900123"),
        ]
        for (iso, typed, want) in good { #expect(Country.e164(iso, typed) == want, "\(iso) \(typed)") }
        let bad: [(String, String)] = [("IN", "98765"), ("IN", "98765432101"), ("IN", ""), ("IN", "abc"), ("SG", "123"), ("IN", "+91")]
        for (iso, typed) in bad { #expect(Country.e164(iso, typed) == nil, "\(iso) \(typed)") }
    }
    @Test func aPastedCodeMovesIntoTheCountry() {
        let pasted: [(String, String, String, String)] = [("+91 98765 43210", "GB", "IN", "9876543210"), ("+971501234567", "IN", "AE", "501234567"), ("+14155550100", "US", "US", "4155550100")]
        for (typed, current, iso, rest) in pasted { let got = Country.split(typed, current: current); #expect(got?.iso == iso); #expect(got?.rest == rest) }
        for alone in ["98765 43210", "+91", "+35799123456"] { let got = Country.split(alone, current: "IN"); #expect(got?.iso == nil, "\(alone)") }
    }
    @Test func numbersNamesAndFlagsReadWell() {
        #expect(Country.pretty("+919876543210") == "+91 98765 43210")
        #expect(Country.pretty("+971501234567") == "+971 501234567")
        #expect(Country.of("IN").flag == "🇮🇳")
        #expect(Country.of("AE") == Country(iso: "AE", name: "United Arab Emirates", dial: "971"))
        let count = Set(Country.all.map(\.iso)).count
        #expect(count == 31)
    }
    @Test func firebasesReasonsAreSaidPlainly() {
        #expect(PhoneCodes.words(17044).message == "That code isn't right. Check the text and try again.")
        #expect(PhoneCodes.words(17020).message == "You're offline. Check your connection and try again.")
    }
    /// Firebase stops the app when it can't come back to it, so the button is hidden unless one of its addresses is there.
    @Test func onlyWithAWayBack() {
        let id = "1:123:ios:abc"
        #expect(PhoneCodes.comesBack(appId: id, clientId: nil, schemes: ["spliteco", "app-1-123-ios-abc"]))
        #expect(PhoneCodes.comesBack(appId: id, clientId: "123-x.apps.googleusercontent.com", schemes: ["com.googleusercontent.apps.123-x"]))
        #expect(!PhoneCodes.comesBack(appId: id, clientId: nil, schemes: ["spliteco", "spliteco-firebase"]))
    }
}
