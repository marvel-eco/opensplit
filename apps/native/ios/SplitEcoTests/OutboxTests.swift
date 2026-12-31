import Foundation
import Testing
@testable import SplitEco

/// A server that answers when it is told to, and keeps what reached it.
@MainActor private final class Server: SendSteps {
    var asked: [String] = [], has: [String: Expense] = [:]
    var fail: APIError?, failPhoto: APIError?
    /// It arrives, but the answer is lost.
    var lost = false
    var shut = false
    private var held: [CheckedContinuation<Void, Never>] = []
    func open() { shut = false; let h = held; held = []; h.forEach { $0.resume() } }

    func post(_ i: Sending) async throws -> Expense {
        asked.append("save \(i.row.id) \(i.body.amountCents) \(i.key)")
        if shut { await withCheckedContinuation { held.append($0) } }
        if let fail { throw fail }
        // The same id again is the same split, as on the real server.
        let e = i.change ? i.row : has[i.row.id] ?? i.row
        has[e.id] = e
        if lost { lost = false; throw APIError(code: "timeout", message: "", status: 0) }
        return e
    }
    func keep(_ i: Sending, photo: Data) async throws -> String { asked.append("photo \(photo.count)"); if let failPhoto { throw failPhoto }; return "bill" }
    func link(bill: String, to expense: String) async throws { asked.append("link \(bill) \(expense)") }
    func follow(_ i: Sending, first: Expense) async throws { asked.append("repeat \(i.repeats ?? "")") }
    func remove(expense: String) async throws { asked.append("delete \(expense)"); if let fail { throw fail }; has[expense] = nil }
}
/// Each wait before another try, let go by the test.
@MainActor private final class Waits {
    var ms: [Int] = []
    private var held: CheckedContinuation<Void, Never>?
    func wait(_ n: Int) async { ms.append(n); await withCheckedContinuation { held = $0 } }
    func go() { held?.resume(); held = nil }
}

@MainActor @Suite struct OutboxTests {
    private let folder = FileManager.default.temporaryDirectory.appending(path: "outbox-\(UUID().uuidString)")
    private let server = Server(), waits = Waits(), outbox: Outbox
    private let offline = APIError.offline
    init() {
        let waits = waits
        outbox = Outbox(folder: folder, steps: server, pause: { await waits.wait($0) }) { _ in }
    }
    private func reopened() -> Outbox { let waits = waits; return Outbox(folder: folder, steps: server, pause: { await waits.wait($0) }) { _ in } }
    private func split(_ id: String, _ cents: Int = 100, change: Bool = false, scan: Bool = false, repeats: String? = nil, at: Double = 1) -> Sending {
        let body = ExpenseBody(groupId: "g", description: "Dinner", category: .food, currency: "INR", amountCents: cents, splitMethod: .equal, paidByUserId: "me", participants: [ParticipantInput(userId: "me"), ParticipantInput(userId: "asha")], expenseDate: "2026-12-31", notes: "kept")
        let row = Expense(id: id, groupId: "g", description: "Dinner", category: .food, currency: "INR", amountCents: cents, splitMethod: .equal, paidByUserId: "me", expenseDate: "2026-12-31", createdBy: "me", createdAt: "", payers: [Payer(userId: "me", paidCents: cents)], shares: [Share(userId: "asha", owedCents: cents)])
        return Sending(id: change ? "\(id)~\(cents)" : id, user: "me", body: body, row: row, key: "key-\(cents)", at: Date(timeIntervalSince1970: at), change: change, draft: Division(mode: .shares, people: ["me", "asha"], shares: ["asha": "2"]).draft,
            scan: scan ? Scan(kind: "receipt", confidence: 1, summary: "") : nil, repeats: repeats)
    }
    private var written: [String] { ((try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []).sorted() }
    /// Until everything that can run has run.
    private func rest() async { for _ in 0..<60 { await Task.yield() } }

    @Test func isWrittenDownBeforeItIsSent() async {
        server.shut = true
        outbox.add(split("a"))
        #expect(written == ["a.json"]); #expect(outbox.items.first?.state == .saving); #expect(outbox.sending)
        await rest(); server.open(); await rest()
        #expect(outbox.items.first?.complete == true); #expect(!outbox.sending); #expect(written.isEmpty)
        outbox.settled(["a"]); #expect(outbox.items.isEmpty)
    }
    @Test func aRefusalStaysWithItsReasonAndIsNeverSentAgainByItself() async {
        server.fail = APIError(code: "validation_failed", message: "Everyone must be in that group", status: 422)
        outbox.add(split("a")); await rest()
        #expect(outbox.items[0].state == .refused); #expect(outbox.items[0].why == "Everyone must be in that group"); #expect(outbox.items[0].draft?.sharesMap["asha"] == "2")
        outbox.wake(); await rest()
        #expect(server.asked.count == 1); #expect(waits.ms.isEmpty)
        let next = reopened(); next.load("me"); await rest()
        #expect(next.items.first?.state == .refused); #expect(server.asked.count == 1)
        outbox.discard("a"); await rest()
        #expect(server.asked.count == 1); #expect(outbox.items.isEmpty); #expect(written.isEmpty)
    }
    @Test func offlineItWaitsLongerAndLongerWithTheSameKey() async {
        server.fail = offline
        outbox.add(split("a")); await rest()
        #expect(outbox.items[0].why == "no internet")
        for _ in 0..<7 { waits.go(); await rest() }
        let want: [Int] = [2000, 4000, 8000, 16000, 32000, 64000, 120_000, 120_000]
        #expect(waits.ms == want)
        server.fail = nil; outbox.wake(); await rest()
        #expect(outbox.items[0].complete); #expect(Set(server.asked).count == 1)
        waits.go()
    }
    @Test func aLostAnswerDoesNotAddItTwice() async {
        server.lost = true
        outbox.add(split("a")); await rest()
        #expect(outbox.items[0].state == .waiting)
        outbox.retry("a"); await rest(); waits.go()
        #expect(outbox.items[0].complete); #expect(server.has.count == 1)
    }
    @Test func twoInARowGoSideBySide() async {
        server.shut = true; outbox.add(split("a")); await rest()
        server.shut = false; outbox.add(split("b", 200, at: 2)); await rest()
        #expect(!outbox.items[0].complete); #expect(outbox.items[1].complete); #expect(outbox.sending)
        server.open(); await rest()
        let left = outbox.items.filter { !$0.complete }.count
        #expect(left == 0)
    }
    @Test func aSecondChangeWaitsForTheFirst() async {
        server.shut = true
        outbox.add(split("a", 100, change: true)); outbox.add(split("a", 200, change: true, at: 2)); await rest()
        #expect(server.asked.count == 1)
        server.open(); await rest()
        #expect(server.asked.count == 2); #expect(server.has["a"]?.amountCents == 200)
    }
    @Test func aPhotoAndARepeatFollowTheSplit() async {
        outbox.add(split("a", scan: true, repeats: "monthly"), photo: Data(count: 5)); await rest()
        let want: [String] = ["save a 100 key-100", "photo 5", "link bill a", "repeat monthly"]
        #expect(server.asked == want); #expect(written.isEmpty)
    }
    @Test func onlyThePhotoIsSentAgain() async {
        server.failPhoto = offline
        outbox.add(split("a", scan: true), photo: Data(count: 5)); await rest()
        #expect(outbox.items[0].saved?.id == "a"); #expect(outbox.items[0].state == .waiting)
        // Closed and opened again.
        outbox.stop(); waits.go(); server.failPhoto = nil; server.asked = []
        let next = reopened(); next.load("me"); await rest()
        let want: [String] = ["photo 5", "link bill a"]
        #expect(server.asked == want); #expect(next.items[0].complete)
    }
    @Test func aRefusedPhotoLeavesTheSplitAndItsRepeat() async {
        server.failPhoto = APIError(code: "too_large", message: "Too large", status: 413)
        outbox.add(split("a", scan: true, repeats: "weekly"), photo: Data(count: 5)); await rest()
        #expect(server.asked.last == "repeat weekly"); #expect(outbox.items[0].complete); #expect(written.isEmpty)
    }
    @Test func closingTheAppLosesNothing() async {
        server.shut = true
        outbox.add(split("b", at: 2)); outbox.add(split("a", at: 1)); await rest()
        server.shut = false
        let next = reopened(); next.load("someone else"); #expect(next.items.isEmpty)
        next.load("me"); await rest()
        let ids: [String] = next.items.map(\.id), want: [String] = ["a", "b"]
        let left = next.items.filter { !$0.complete }.count
        #expect(ids == want); #expect(left == 0)
        #expect(next.items[0].body.notes == "kept"); #expect(next.items[0].draft?.uiMethod == .shares)
        server.open(); await rest()
    }
    @Test func discardedOnItsWayItIsDeletedOnceItArrives() async {
        server.shut = true
        outbox.add(split("a")); await rest()
        outbox.discard("a"); #expect(outbox.items.first?.gone == true)
        server.open(); await rest()
        #expect(server.asked.last == "delete a"); #expect(server.has.isEmpty); #expect(outbox.items.isEmpty)
    }
    @Test func discardedAfterALostAnswerItIsDeletedToo() async {
        server.lost = true
        outbox.add(split("a")); await rest()
        waits.go(); server.fail = offline; outbox.discard("a"); await rest()
        #expect(outbox.items.first?.gone == true)
        server.fail = nil; outbox.wake(); await rest(); waits.go()
        #expect(server.has.isEmpty); #expect(outbox.items.isEmpty); #expect(written.isEmpty)
    }
    @Test func whatTheListsHaveIsNotCountedTwice() async {
        server.failPhoto = offline
        outbox.add(split("a", scan: true), photo: Data(count: 5)); await rest()
        outbox.settled(["a"]); #expect(outbox.items.first?.known == true)
        server.failPhoto = nil; outbox.wake(); await rest(); waits.go()
        outbox.settled(["a"]); #expect(outbox.items.isEmpty)
    }
    @Test func whichFailuresGoAgain() {
        func again(_ status: Int, _ code: String = "") -> Bool { APIError(code: code, message: "", status: status).passes }
        for s in [0, 401, 429, 503] { #expect(again(s), "\(s)") }
        for s in [400, 404, 422] { #expect(!again(s), "\(s)") }
        #expect(again(409, "idempotency_conflict")); #expect(!again(409, "conflict"))
        #expect(newExpenseId().wholeMatch(of: #/exp_[0-9a-f]{24}/#) != nil); #expect(outbox.picture("none") == nil)
    }
}
