import Foundation

/// Saving: on its way. Waiting: it goes again by itself. Refused: the server said no, and only you can change that.
nonisolated enum SendState: String, Codable, Sendable { case saving, waiting, refused }

/// A split this phone is still saving: the whole form, so nothing typed is lost if the app closes.
nonisolated struct Sending: Codable, Hashable, Identifiable, Sendable {
    /// For a new split, the expense's own id, made here; however often it is sent, the server saves it once.
    var id: String
    var user: String
    var body: ExpenseBody
    /// What its row shows, with the shares the server will work out.
    var row: Expense
    var key: String
    var at: Date
    /// It changes an expense the server has; `moved` into another group.
    var change = false
    var moved = false
    /// How it was divided, to open the form again as it was.
    var draft: DraftState?
    /// The scan it came from: a kept bill, or one still to be kept with its photo, which has a file of its own.
    var bill: String?
    var scan: Scan?
    var repeats: String?
    var state = SendState.saving
    var why = ""
    /// Times it was sent without an answer.
    var tries = 0
    /// The server has the expense; only its photo or its repeat is left.
    var saved: Expense?
    /// Discarded, but it may have arrived: the server is asked to delete it.
    var gone = false
    /// The lists and balances on this phone have it already.
    var known = false

    var shown: Expense { saved ?? row }
    /// The server has all of it.
    var complete: Bool { saved != nil && bill == nil && scan == nil && repeats == nil && !gone }
}

nonisolated func newExpenseId() -> String { "exp_" + (0..<12).map { _ in String(format: "%02x", Int(UInt8.random(in: .min ... .max))) }.joined() }
/// Milliseconds before the next try: 2 s, then longer and longer, at most 2 minutes.
nonisolated func retryDelay(_ tries: Int) -> Int { min(2000 << min(max(tries - 1, 0), 6), 120_000) }
nonisolated extension APIError {
    /// Whether a failed send goes again by itself: no answer, or the server's own trouble.
    var passes: Bool { status < 400 || status >= 500 || [401, 408, 425, 429].contains(status) || (status == 409 && code == "idempotency_conflict") }
}

/// The steps of a save, as the server takes them.
@MainActor protocol SendSteps: AnyObject {
    func post(_ i: Sending) async throws -> Expense
    /// Keeps the scan with its photo, and says as which bill.
    func keep(_ i: Sending, photo: Data) async throws -> String
    func link(bill: String, to expense: String) async throws
    func follow(_ i: Sending, first: Expense) async throws
    /// Gone already is fine too.
    func remove(expense: String) async throws
}

/// The splits this phone is still saving. Each is written to its own file before the Add expense sheet closes,
/// and leaves once the server has all of it. Splits go side by side; a change waits for the one before it to the
/// same expense.
@MainActor final class Outbox {
    /// The server took the expense itself.
    var onSaved: (Sending) -> Void = { _ in }
    /// It stopped: it waits, or was refused.
    var onStopped: (Sending) -> Void = { _ in }
    /// Nothing is on its way any more.
    var onQuiet: () -> Void = {}

    private(set) var items: [Sending] = []
    private var busy: Set<String> = []
    private var timers: [String: Task<Void, Never>] = [:]
    /// A save is on its way, so an answer that comes in now may or may not have it.
    var sending: Bool { !busy.isEmpty }

    private let folder: URL
    private unowned let steps: any SendSteps
    private let pause: (Int) async -> Void
    private let changed: ([Sending]) -> Void
    init(folder: URL, steps: any SendSteps, pause: @escaping (Int) async -> Void = { try? await Task.sleep(for: .milliseconds($0)) }, changed: @escaping ([Sending]) -> Void) {
        self.folder = folder; self.steps = steps; self.pause = pause; self.changed = changed
    }

    private func file(_ id: String) -> URL { folder.appending(path: id.replacing("~", with: "-") + ".json") }
    private func photo(_ id: String) -> URL { folder.appending(path: id.replacing("~", with: "-") + ".jpg") }
    private func delete(_ file: URL) { try? FileManager.default.removeItem(at: file) }
    private func show(_ l: [Sending]) { items = l; changed(l) }
    private func get(_ id: String) -> Sending? { items.first { $0.id == id } }
    @discardableResult private func put(_ i: Sending) -> Sending { write(i); show(items.map { $0.id == i.id ? i : $0 }); return i }
    /// Whole or not at all: a new file takes the old one's place. Readable while the phone is locked, so a save can finish.
    private func write(_ i: Sending) { if let d = try? JSONEncoder().encode(i) { store(d, in: file(i.id)) } }
    private func store(_ d: Data, in file: URL) {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? d.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    private func drop(_ id: String) { timers.removeValue(forKey: id)?.cancel(); delete(file(id)); delete(photo(id)); show(items.filter { $0.id != id }) }

    /// What was still waiting when the app was last open, oldest first. Everything but a refusal starts over.
    func load(_ user: String) {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        var left: [Sending] = []
        for f in files where f.pathExtension == "json" {
            guard let d = try? Data(contentsOf: f), var i = try? JSONDecoder().decode(Sending.self, from: d), i.user == user, get(i.id) == nil else { continue }
            if i.complete { delete(f); continue }
            if i.state != .refused { i.state = .saving; i.why = ""; i.tries = 0 }
            left.append(i)
        }
        guard !left.isEmpty else { return }
        left.sort { $0.at < $1.at }
        show(left + items)
        left.forEach { run($0.id) }
    }
    /// Written down, on screen and on its way, all before this returns.
    func add(_ i: Sending, photo picture: Data? = nil) {
        if let picture { store(picture, in: photo(i.id)) }
        write(i); show(items + [i]); run(i.id)
    }
    func picture(_ id: String) -> Data? { try? Data(contentsOf: photo(id)) }
    /// Sends everything that waits now.
    func wake() { items.filter { $0.state == .waiting }.forEach { run($0.id) } }
    func retry(_ id: String) { run(id, asked: true) }
    func discard(_ id: String) {
        guard var i = get(id) else { return }
        // Sent before, so it may be there although no answer came.
        if !i.change, i.saved == nil, i.state != .refused, busy.contains(id) || i.tries > 0 { i.gone = true; put(i); run(id) } else { drop(id) }
    }
    /// Signed out: it stays on this phone for when the same person is back.
    func stop() { timers.values.forEach { $0.cancel() }; timers = [:]; show([]) }
    func forget() { stop(); delete(folder) }

    /// The lists on screen were read after these had been saved.
    func settled(_ ids: Set<String>) {
        guard !ids.isEmpty else { return }
        show(items.map { var i = $0; if ids.contains(i.id) { i.known = true }; return i }.filter { !($0.known && $0.complete) })
    }

    private func run(_ id: String, asked: Bool = false) {
        guard var i = get(id), !busy.contains(id), !i.complete, i.state != .refused || asked else { return }
        if items.prefix(while: { $0.id != id }).contains(where: { $0.row.id == i.row.id && $0.saved == nil && $0.state != .refused }) { return }
        busy.insert(id); timers.removeValue(forKey: id)?.cancel()
        if i.state != .saving { i.state = .saving; i.why = ""; put(i) }
        Task {
            var again = 0
            do { try await send(id) } catch { again = stopped(id, error as? APIError ?? APIError(code: "unknown", message: "Something went wrong. Try again.", status: 0)) }
            busy.remove(id)
            if again > 0 {
                timers[id] = Task { await pause(again); if Task.isCancelled { return }; timers[id] = nil; run(id) }
            }
            // Discarded while it was on its way, or a change that waited for this one.
            items.filter { !busy.contains($0.id) && $0.state == .saving && !$0.complete }.forEach { run($0.id) }
            if busy.isEmpty { onQuiet() }
        }
    }

    private func send(_ id: String) async throws {
        guard let first = get(id) else { return }
        if first.gone { try await steps.remove(expense: first.shown.id); drop(id); return }
        if first.saved == nil {
            let e = try await steps.post(first)
            guard var i = get(id) else { return }
            i.saved = e
            put(i)
            if i.gone { return }
            onSaved(i)
        }
        if let i = get(id), i.scan != nil {
            var bill: String?
            if let p = picture(id) { bill = try await steps.keep(i, photo: p) }
            if var i = get(id) { i.scan = nil; i.bill = bill; put(i) }
            delete(photo(id))
        }
        if let i = get(id), let bill = i.bill, let e = i.saved {
            try await steps.link(bill: bill, to: e.id)
            if var i = get(id) { i.bill = nil; put(i) }
        }
        if let i = get(id), i.repeats != nil, let e = i.saved {
            try await steps.follow(i, first: e)
            if var i = get(id) { i.repeats = nil; put(i) }
        }
        if get(id)?.complete == true { delete(file(id)) }
    }

    /// What to do about a failure; how long to wait before it goes again, or 0.
    private func stopped(_ id: String, _ e: APIError) -> Int {
        guard var i = get(id) else { return 0 }
        i.tries += 1
        if i.gone {
            if e.passes { i.state = .waiting; put(i); return retryDelay(i.tries) }
            drop(id); return 0
        }
        var said = i
        said.state = e.passes ? .waiting : .refused
        said.why = why(e)
        onStopped(said)
        if e.passes { put(said); return retryDelay(said.tries) }
        if i.saved == nil { put(said); return 0 }
        // The expense is in; only its photo or its repeat was refused, and sending that again won't help.
        if i.scan != nil || i.bill != nil { i.scan = nil; i.bill = nil } else { i.repeats = nil }
        delete(photo(id)); put(i)
        if i.complete { delete(file(id)) }
        return 0
    }
    private func why(_ e: APIError) -> String {
        if e.code == "timeout" { return "no answer yet" }
        if e.status == 0 { return "no internet" }
        if e.status == 401 { return "signed out" }
        return e.passes ? "the server is busy" : e.message
    }
}
