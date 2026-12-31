import Foundation
import Testing
@testable import SplitEco

/// The paths `notificationUrl` makes in apps/projects-worker.
nonisolated struct PushLinkTests {
    @Test func opensWhatItIsAbout() {
        #expect(PushLink("/orgs?group=spg_1&expense=exp_2") == .expense("exp_2", group: "spg_1"))
        #expect(PushLink("/orgs?group=spg_1") == .group("spg_1"))
        #expect(PushLink("/orgs?insights=1") == .insights)
        #expect(PushLink("/orgs") == .inbox)
        #expect(PushLink("/orgs?expense=exp_2") == .expense("exp_2", group: nil))
        #expect(PushLink("/orgs?friend=frn_dev") == .person("frn_dev"))
    }
    @Test func linksToTheWebsite() throws {
        func open(_ s: String) throws -> Opened? { Opened(try #require(URL(string: s))) }
        let pages: [(String, Opened)] = [
            ("https://spliteco.app/join?code=ab12cd", .invite("ab12cd")), ("spliteco://join?code=AB12-CD", .invite("ab12cd")),
            ("https://spliteco.app/orgs?group=spg_1&expense=exp_2", .page(.expense("exp_2", group: "spg_1"))), ("https://spliteco.app/orgs/?expense=exp_2#top", .page(.expense("exp_2", group: nil))),
        ]
        for (address, want) in pages { let got = try open(address); #expect(got == want, "\(address)") }
        for address in ["https://spliteco.app/orgs", "https://spliteco.app/", "https://spliteco.app/pay/abc", "https://spliteco.app/join", "https://example.com/join?code=ab12cd", "http://spliteco.app/join?code=ab12cd", "spliteco://share"] {
            let got = try open(address); #expect(got == nil, "\(address)")
        }
    }
    @Test func ignoresAnythingElse() {
        #expect(PushLink("") == .inbox)
        #expect(PushLink("/orgs?group=..%2F..%2Fauth") == .inbox)
        #expect(PushLink("/orgs?group=spg_1&expense=a%2Fb") == .group("spg_1"))
    }
}
