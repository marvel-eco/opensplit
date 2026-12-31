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
    @Test func ignoresAnythingElse() {
        #expect(PushLink("") == .inbox)
        #expect(PushLink("/orgs?group=..%2F..%2Fauth") == .inbox)
        #expect(PushLink("/orgs?group=spg_1&expense=a%2Fb") == .group("spg_1"))
    }
}
