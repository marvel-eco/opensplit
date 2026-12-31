import SwiftUI
import UIKit
import WidgetKit

/// Everything on screen, in one place. It opens from the last copy on this
/// phone, so the app is never blank, then catches up with the server.
@Observable final class Store: SendSteps {
    enum Phase { case launching, signedOut, ready }
    private(set) var phase: Phase = .launching
    var me: User?
    var groups: [SplitGroup] = []
    /// With what this phone is still saving. `said` is the server's.
    private(set) var balances: Balances?
    var activity: [ActivityItem] = []
    /// The newest hundred, with what this phone is still saving. `listed` is the server's.
    private(set) var expenses: [Expense] = []
    var settlements: [Settlement] = []
    /// Each group\'s own list of who pays whom.
    private(set) var transfers: [String: [Transfer]] = [:]
    var addedFriends: [Friend] = []
    var handles: [String: String] = [:]
    var notifications: [AppNotification] = []
    /// The open payment cards you shared, as the pages that show them last read them.
    var requests: [PaymentRequest] = []
    var unread = 0
    var loaded = false
    var offline = false
    /// The first load didn't work and there is nothing saved to show.
    var failed = false
    /// When the lists on this phone were last brought up to date.
    var savedAt: Date?
    /// The expense that has just been saved, so its row can glow as the sheet folds into it.
    var fresh: String?
    /// Where the last split went, for the next one.
    @ObservationIgnored var lastSplit: LastSplit?
    /// The splits this phone is still saving, laid over what the server sent.
    private(set) var sendings: [Sending] = [] { didSet { lay() } }
    /// Saved a moment ago: their rows show a tick.
    private(set) var ticked: Set<String> = []
    /// The rows on screen now, so a save that ends somewhere else can say so in words.
    @ObservationIgnored var onScreen: Set<String> = []
    @ObservationIgnored private(set) lazy var outbox = makeOutbox()
    /// Something was saved, or a refresh was held back, while saves were on their way.
    @ObservationIgnored private var behind = false
    @ObservationIgnored private var background = UIBackgroundTaskIdentifier.invalid

    private var said: Balances? { didSet { lay() } }
    private var listed: [Expense] = [] { didSet { lay() } }
    private var ledgers: [String: GroupBalances] = [:] { didSet { lay() } }
    /// A picture shared from another app, on its way to the scanner.
    var shared: Data?
    /// Who in this phone's contacts is on SplitEco. Kept only while the app is open.
    var contacts: FoundContacts?
    /// Names of people picked from contacts, until the server lists them.
    private var met: [String: String] = [:]
    /// Expenses older than the newest hundred, fetched for a page that needed them.
    private var older: [String: Expense] = [:] { didSet { lay() } }
    /// Short message at the top of the screen.
    var toast: Toast?

    struct Toast: Identifiable { var text: String; var failed = false; var undo: (() -> Void)?; let id = UUID() }

    let api = API()
    private var live: Realtime?
    private var refreshTask: Task<Void, Never>?

    var myId: String { me?.id ?? "" }

    // MARK: Session

    func launch() async {
        guard let token = Keychain.token else { phase = .signedOut; return }
        restore()
        await api.use(token: token, org: UserDefaults.standard.string(forKey: "org"))
        if me != nil, UserDefaults.standard.string(forKey: "org") != nil { phase = .ready; loadOutbox() }
        do { try await openSpace() } catch let e as APIError where e.status == 401 { await signOut(remote: false); return } catch {
            if me == nil { phase = .signedOut; say(error) } else { offline = true }
            return
        }
        phase = .ready
        loadOutbox()
        connect()
        await refresh()
        await Push.shared.sync(api)
    }

    func signedIn(token: String) async throws {
        await api.use(token: token)
        try await openSpace()
        Keychain.token = token
        withAnimation(Motion.page) { phase = .ready }
        loadOutbox()
        connect()
        await refresh()
        await Push.shared.sync(api)
    }

    private nonisolated struct Profile: Decodable, Sendable { var user: User }
    private nonisolated struct Orgs: Decodable, Sendable { nonisolated struct Org: Decodable, Sendable { var id: String }; var organizations: [Org] }

    private func openSpace() async throws {
        async let profile: Profile = api.get("/v1/auth/profile")
        async let list: Orgs = api.get("/v1/organizations")
        var (p, orgs) = try await (profile, list)
        if orgs.organizations.isEmpty {
            // The server makes your space at sign-in; this is its documented fallback, same slug rule.
            let slug = "personal-" + p.user.id.lowercased().replacing(#/[^a-z0-9]+/#, with: "-")
            let name = p.user.displayName ?? p.user.email?.split(separator: "@").first.map(String.init) ?? "Personal"
            let _: API.Empty? = try? await api.send("POST", "/v1/organizations", body: ["name": name, "slug": String(slug.prefix(63))])
            orgs = try await api.get("/v1/organizations")
        }
        guard let org = orgs.organizations.first else { throw APIError(code: "no_space", message: "Your account isn't ready yet. Try again in a moment.", status: 0) }
        me = p.user
        UserDefaults.standard.set(org.id, forKey: "org")
        await api.use(org: org.id)
    }

    func signOut(remote: Bool = true) async {
        live?.stop(); live = nil
        refreshTask?.cancel()
        outbox.stop()
        if remote {
            // Never wait long on a slow server to leave.
            let api = api
            await withTaskGroup(of: Void.self) { g in
                g.addTask { await Push.shared.signOut(); let _: API.Empty? = try? await api.send("POST", "/v1/auth/logout", body: [String: String]()) }
                g.addTask { try? await Task.sleep(for: .seconds(2.5)) }
                await g.next()
                g.cancelAll()
            }
        }
        if !remote { await Push.shared.signOut() }
        Keychain.token = nil
        UserDefaults.standard.removeObject(forKey: "org")
        Standing.saved = nil
        shared = nil; contacts = nil; met = [:]; older = [:]; lastSplit = nil
        if remote { SharedPhoto.clear() }
        WidgetCenter.shared.reloadAllTimelines()
        try? FileManager.default.removeItem(at: Self.file)
        await api.use(token: nil)
        withAnimation(Motion.page) { phase = .signedOut }
        me = nil; groups = []; said = nil; activity = []; listed = []; settlements = []; ledgers = [:]; ticked = []; behind = false
        addedFriends = []; handles = [:]; notifications = []; requests = []; unread = 0; loaded = false; failed = false; savedAt = nil
    }

    // MARK: Loading

    private nonisolated struct Groups: Decodable, Sendable { var groups: [SplitGroup] }
    private nonisolated struct Expenses: Decodable, Sendable { var expenses: [Expense] }
    private nonisolated struct Settlements: Decodable, Sendable { var settlements: [Settlement] }
    private nonisolated struct Activity: Decodable, Sendable { var items: [ActivityItem] }
    private nonisolated struct Friends: Decodable, Sendable { var friends: [Friend] }
    private nonisolated struct Handles: Decodable, Sendable { var handles: [PaymentHandle] }
    private nonisolated struct Notes: Decodable, Sendable { var notifications: [AppNotification]; var unreadCount: Int }

    func refresh() async {
        // An answer that comes in while a save is on its way may or may not have it, so it waits its turn.
        if outbox.sending { behind = true; return }
        let saved = Set(sendings.filter { $0.saved != nil }.map(\.id))
        do {
            async let g: Groups = api.get("/splits/groups")
            async let b: Balances = api.get("/splits/balances")
            async let a: Activity = api.get("/splits/activity")
            async let e: Expenses = api.get("/splits/expenses")
            async let s: Settlements = api.get("/splits/settlements")
            async let f: Friends = api.get("/splits/friends")
            async let h: Handles = api.get("/splits/payment-handles")
            async let n: Notes = api.get("/splits/notifications")
            let (groups, balances, activity, expenses, settlements, friends, handles, notes) = try await (g, b, a, e, s, f, h, n)
            // The first time, what there is shows at once. After that, a group's own list changes with the rest.
            let sums = loaded ? await fetchLedgers(groups.groups) : nil
            if outbox.sending { behind = true; return }
            withAnimation(Motion.roll) {
                self.groups = groups.groups
                said = balances
                self.activity = activity.items
                listed = expenses.expenses
                if let sums { ledgers = sums }
                self.settlements = settlements.settlements
                self.addedFriends = friends.friends
                self.handles = Dictionary(handles.handles.map { ($0.userId, $0.upiId) }, uniquingKeysWith: { a, _ in a })
                self.notifications = notes.notifications
                self.unread = notes.unreadCount
                loaded = true
                offline = false
                failed = false
                savedAt = .now
                // One dated further back than the lists go stays on this phone.
                let have = Set(listed.map(\.id))
                for i in sendings where saved.contains(i.id) && !have.contains(i.shown.id) { older[i.shown.id] = i.shown }
                outbox.settled(saved)
            }
            behind = false
            tellWidget()
            save()
            if sums == nil { let l = await fetchLedgers(self.groups); if outbox.sending { behind = true } else { withAnimation(Motion.roll) { ledgers = l }; save() } }
        } catch let e as APIError {
            if e.status == 401 { await signOut(remote: false) } else if !loaded { withAnimation(Motion.fade) { failed = true } } else if e.status == 0 { withAnimation(Motion.fade) { offline = true } } else { say(e) }
        } catch is CancellationError {} catch { if loaded { say(error) } else { withAnimation(Motion.fade) { failed = true } } }
    }

    private func tellWidget() {
        guard let balances = said, let org = UserDefaults.standard.string(forKey: "org") else { return }
        let old = Standing.saved, new = Standing(balances: balances.overallBalances, currency: Currency.preferred, org: org)
        Standing.saved = new
        if !new.says(old) { WidgetCenter.shared.reloadAllTimelines() }
    }

    /// Several events in a burst become one refresh.
    func refreshSoon() {
        refreshTask?.cancel()
        refreshTask = Task {
            try? await Task.sleep(for: .milliseconds(250))
            if !Task.isCancelled { await refresh() }
        }
    }

    private func connect() {
        guard let token = Keychain.token else { return }
        live?.stop()
        live = Realtime(base: api.base, token: token) { [weak self] in self?.refreshSoon() }
        live?.start()
    }
    func wake() { guard phase == .ready else { return }; live?.start(); outbox.wake(); refreshSoon(); if loaded { Task { await Push.shared.sync(api) } } }

    // MARK: Last copy on this phone

    /// Before the outbox: a new expense that didn't reach the server.
    private nonisolated struct Unsent: Codable, Sendable { var id: String; var body: ExpenseBody }
    private nonisolated struct Saved: Codable, Sendable {
        var me: User; var groups: [SplitGroup]; var balances: Balances?; var activity: [ActivityItem]
        var expenses: [Expense]; var settlements: [Settlement]; var addedFriends: [Friend]; var handles: [String: String]; var savedAt: Date?; var unsent: [Unsent]?; var ledgers: [String: GroupBalances]?
    }
    private static let file = URL.cachesDirectory.appending(path: "last.json")
    private func save() {
        guard let me else { return }
        let s = Saved(me: me, groups: groups, balances: said, activity: activity, expenses: listed, settlements: settlements, addedFriends: addedFriends, handles: handles, savedAt: savedAt, ledgers: ledgers)
        if let d = try? JSONEncoder().encode(s) { try? d.write(to: Self.file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    }
    private func restore() {
        guard let d = try? Data(contentsOf: Self.file), let s = try? JSONDecoder().decode(Saved.self, from: d) else { return }
        me = s.me; groups = s.groups; said = s.balances; activity = s.activity
        listed = s.expenses; settlements = s.settlements; addedFriends = s.addedFriends; handles = s.handles; savedAt = s.savedAt; ledgers = s.ledgers ?? [:]
        loaded = true
        // Left by the version before the outbox. They keep the key they were first sent with.
        for u in s.unsent ?? [] {
            let b = u.body, weights = b.participants.map { $0.exactCents.map(Double.init) ?? $0.percentage ?? $0.shares ?? 1 }
            let row = Expense(id: u.id, groupId: b.groupId, description: b.description, category: b.category, currency: b.currency, amountCents: b.amountCents, splitMethod: b.splitMethod, paidByUserId: b.paidByUserId, expenseDate: b.expenseDate,
                notes: b.notes, status: b.status, createdBy: s.me.id, createdAt: Self.stamp(), payers: b.payers ?? [Payer(userId: b.paidByUserId, paidCents: b.amountCents)],
                shares: zip(b.participants, allocate(b.amountCents, weights)).map { Share(userId: $0.userId, owedCents: $1) }, eventId: b.eventId, receiptUrl: b.receiptUrl)
            outbox.add(Sending(id: u.id, user: s.me.id, body: b, row: row, key: u.id, at: .now))
        }
        if s.unsent?.isEmpty == false { save() }
    }

    // MARK: Looking things up

    func group(_ id: String?) -> SplitGroup? { groups.first { $0.id == id } }
    func expense(_ id: String?) -> Expense? { expenses.first { $0.id == id } ?? id.flatMap { older[$0] }.map(now) }
    /// As the server last had it, without a change that is on its way.
    func server(_ id: String) -> Expense? { listed.first { $0.id == id } ?? older[id] }
    /// The split behind a row that is still being saved.
    func sending(_ id: String) -> Sending? { sendings.last { !$0.gone && $0.shown.id == id && !$0.complete } }
    /// What the spending graphs add up: not what the server refused.
    var counted: [Expense] {
        let no = Set(sendings.filter { !$0.change && $0.state == .refused }.map(\.row.id))
        return no.isEmpty ? expenses : expenses.filter { !no.contains($0.id) }
    }
    /// As it will be once a change on its way is saved.
    private func now(_ e: Expense) -> Expense { sendings.last { $0.change && !$0.known && $0.state != .refused && $0.shown.id == e.id }?.shown ?? e }
    /// Lays the splits still being saved over the server's lists and balances.
    private func lay() {
        let have = Set(listed.map(\.id))
        let new = sendings.filter { !$0.change && !$0.gone && !$0.known && !have.contains($0.shown.id) }.map(\.shown)
        let left = sendings.filter { !$0.known && !$0.gone && $0.state != .refused }
        var entered = left.filter { !$0.change && !have.contains($0.shown.id) }.map { Entered(e: $0.shown) }
        for id in Set(left.filter(\.change).map(\.shown.id)) {
            guard let old = server(id), let new = left.last(where: { $0.change && $0.shown.id == id }) else { continue }
            entered += [Entered(e: old, out: true), Entered(e: new.shown)]
        }
        let e: [Expense] = Array(new.reversed()) + listed.map(now)
        let b = said?.with(entered, me: myId)
        let t = ledgers.reduce(into: [String: [Transfer]]()) { out, g in out[g.key] = g.value.with(entered.filter { $0.e.groupId == g.key }).transfers }
        if e != expenses { expenses = e }
        if b != balances { balances = b }
        if t != transfers { transfers = t }
    }
    /// Every split you are both in, as far as this phone knows.
    func with(_ id: String) -> [Expense] {
        let known = Set(expenses.map(\.id))
        return (expenses + older.values.filter { !known.contains($0.id) }.map(now)).filter { $0.has(id) && $0.has(myId) }
    }
    /// As far back as one answer goes.
    func fetchWith(_ id: String) async throws {
        let r: Expenses = try await api.get("/splits/expenses", ["friendId": id, "limit": "250"])
        withAnimation(Motion.page) { older = older.filter { !($0.value.has(id) && $0.value.has(myId)) }.merging(r.expenses.map { ($0.id, $0) }) { $1 } }
    }
    /// One that may be on no list here: an older one, or one a notification is about.
    func fetch(_ id: String) async throws {
        guard !expenses.contains(where: { $0.id == id }), sending(id) == nil else { return }
        do { let r: OneExpense = try await api.get("/splits/expenses/\(id)"); withAnimation(Motion.fade) { older[id] = r.expense } }
        catch let e as APIError { if e.status == 404 { older[id] = nil }; throw e }
    }
    var sharedGroups: [SplitGroup] { groups.filter { $0.type != .personal } }
    var personal: SplitGroup? { groups.first { $0.type == .personal } }
    /// Where an expense can move: a personal one into a group, one that's only yours back to Personal.
    func homes(for e: Expense) -> [SplitGroup] {
        guard let personal else { return [] }
        // An expense stays in the space it was added in, so one a friend added can't move into yours.
        if let org = e.orgId, org != personal.orgId { return [] }
        if e.groupId == personal.id { return sharedGroups.filter { $0.orgId == personal.orgId } }
        return e.shares.allSatisfy({ $0.userId == myId }) && e.payers.allSatisfy({ $0.userId == myId }) ? [personal] : []
    }

    func balance(of group: String) -> [Money] {
        balances?.groups.first { $0.groupId == group }?.actorBalances.filter { $0.amountCents != 0 } ?? []
    }

    /// Everyone you split with: from balances, then people you added yourself.
    var people: [Friend] {
        var out = balances?.friends ?? []
        for f in addedFriends where !out.contains(where: { $0.userId == f.userId }) { out.append(f) }
        return out.sorted { abs($0.netBalances?.lead?.amountCents ?? 0) > abs($1.netBalances?.lead?.amountCents ?? 0) }
    }

    func name(_ id: String) -> String {
        if id == myId { return me?.displayName ?? "You" }
        if let f = said?.friends.first(where: { $0.userId == id }) ?? addedFriends.first(where: { $0.userId == id }) { return f.displayName }
        for g in groups { if let m = g.members.first(where: { $0.userId == id }) { return m.displayName } }
        return met[id] ?? "Someone"
    }
    func first(_ id: String) -> String { id == myId ? "You" : name(id).split(separator: " ").first.map(String.init) ?? "Someone" }

    // MARK: Changes

    private nonisolated struct OneExpense: Decodable, Sendable { var expense: Expense }
    private nonisolated struct OneGroup: Decodable, Sendable { var group: SplitGroup }

    @discardableResult
    func save(_ body: ExpenseBody, editing id: String?, key: String) async throws -> Expense {
        let r: OneExpense = if let id {
            try await api.send("PATCH", "/splits/expenses/\(id)", body: body, key: key)
        } else {
            try await api.send("POST", "/splits/expenses", body: body, key: key)
        }
        if let i = listed.firstIndex(where: { $0.id == r.expense.id }) { listed[i] = r.expense } else if older[r.expense.id] != nil { older[r.expense.id] = r.expense } else { listed.insert(r.expense, at: 0) }
        return r.expense
    }

    /// On screen and written down before this returns; the outbox does the rest. iOS gives it a while longer when you leave the app.
    func send(_ i: Sending, photo: Data? = nil) {
        withAnimation(Motion.page) { outbox.add(i, photo: photo) }
        if background == .invalid { background = UIApplication.shared.beginBackgroundTask(withName: "Saving a split") { [weak self] in self?.rest() } }
    }
    private func rest() { if background != .invalid { UIApplication.shared.endBackgroundTask(background); background = .invalid } }
    private func loadOutbox() { outbox.load(myId) }
    static func stamp() -> String { Date.now.formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }

    private func makeOutbox() -> Outbox {
        let o = Outbox(folder: URL.applicationSupportDirectory.appending(path: "outbox"), steps: self) { [weak self] l in withAnimation(Motion.roll) { self?.sendings = l } }
        o.onSaved = { [weak self] i in
            guard let self else { return }
            let id = i.shown.id
            behind = true
            ticked.insert(id)
            Task { try? await Task.sleep(for: .milliseconds(2600)); self.ticked.remove(id) }
            if onScreen.contains(id) { Haptics.success() } else { say("\(i.body.description) saved") }
        }
        o.onStopped = { [weak self] i in
            guard let self else { return }
            if i.saved != nil {
                if i.state == .refused { fail("\(i.body.description) is saved, but \(i.scan != nil || i.bill != nil ? "its receipt photo isn't" : "repeating it could not be set up")") }
            } else if i.tries == 1 || i.state == .refused {
                Haptics.error()
                if !onScreen.contains(i.shown.id) { fail("\(i.body.description) isn't saved yet: \(i.why)") }
            }
            if i.why == "signed out" { behind = true }
        }
        o.onQuiet = { [weak self] in
            guard let self else { return }
            rest()
            if behind { refreshSoon() }
        }
        return o
    }

    // The outbox's steps

    func post(_ i: Sending) async throws -> Expense {
        var b = i.body
        // Spending of your own goes to Personal, which is made with the first one.
        if !i.change, b.groupId == nil, i.row.others(than: myId).isEmpty { b.groupId = try await ensurePersonal().id }
        b.omitGroup = i.change && !i.moved
        // One left by an older version has no id of its own to bring.
        if !i.change, i.id.hasPrefix("exp_") { b.id = i.id }
        let r: OneExpense = if i.change { try await api.send("PATCH", "/splits/expenses/\(i.row.id)", body: b, key: i.key) } else { try await api.send("POST", "/splits/expenses", body: b, key: i.key) }
        return r.expense
    }
    func keep(_ i: Sending, photo: Data) async throws -> String { try await keepBill(i.scan!, photo: photo, key: "\(i.key)-photo") }
    func follow(_ i: Sending, first: Expense) async throws {
        var b = i.body
        b.groupId = first.groupId
        try await repeatExpense(b, first: first, cadence: i.repeats!, key: i.key)
    }
    func remove(expense: String) async throws { do { try await api.delete("/splits/expenses/\(expense)") } catch let e as APIError where e.status == 404 {} }

    func repeatExpense(_ body: ExpenseBody, first: Expense, cadence: String, key: String) async throws {
        nonisolated struct R: Encodable, Sendable { var groupId: String?; var description: String; var cadence: String; var nextRunDate: String; var expenseTemplate: ExpenseBody; var firstExpenseId: String }
        let _: API.Empty = try await api.send("POST", "/splits/recurring", body: R(groupId: body.groupId, description: body.description, cadence: cadence,
            nextRunDate: Day.iso(Cadence.next(after: Day.date(body.expenseDate), cadence)), expenseTemplate: body, firstExpenseId: first.id), key: "\(key)-recurring")
    }

    /// The row goes at once and the list closes up; Undo stays for five seconds.
    func delete(_ e: Expense) {
        Haptics.delete()
        for i in sendings where i.change && i.shown.id == e.id { outbox.discard(i.id) }
        let activityBefore = activity, old = older[e.id]
        older[e.id] = nil
        withAnimation(Motion.page) { listed.removeAll { $0.id == e.id }; activity.removeAll { $0.expenseId == e.id } }
        func back() { withAnimation(Motion.page) { older[e.id] = old; if server(e.id) == nil { listed.insert(e, at: 0) }; activity = activityBefore } }
        let gone = Task { () -> Bool in
            do { try await api.delete("/splits/expenses/\(e.id)"); refreshSoon(); return true } catch { back(); say(error); return false }
        }
        say("\(e.description) deleted") { [weak self] in
            back()
            Task {
                guard let self, await gone.value else { return }
                do { try await self.api.delete("/splits/expenses/\(e.id)", ["restore": "1"]); self.refreshSoon() } catch { self.say(error); self.refreshSoon() }
            }
        }
    }

    /// Who owes whom between you and each person in a group, by the server's own sum
    /// (simplified when the group simplifies debts), so every screen says the same.
    func pairs(in group: String) -> [(id: String, money: Money)] {
        (transfers[group] ?? []).compactMap { t in
            t.toUserId == myId ? (t.fromUserId, Money(currency: t.currency, amountCents: t.amountCents))
                : t.fromUserId == myId ? (t.toUserId, Money(currency: t.currency, amountCents: -t.amountCents)) : nil
        }.sorted { abs($0.money.amountCents) > abs($1.money.amountCents) }
    }
    private func fetchLedgers(_ groups: [SplitGroup]) async -> [String: GroupBalances] {
        let api = api, ids = groups.filter { $0.type != .personal }.map(\.id)
        let got = await withTaskGroup(of: (String, GroupBalances?).self) { g in
            for id in ids { g.addTask { let b: GroupBalances? = try? await api.get("/splits/groups/\(id)/balances"); return (id, b) } }
            var out: [String: GroupBalances] = [:]
            for await (id, t) in g { if let t { out[id] = t } }
            return out
        }
        return ledgers.filter { ids.contains($0.key) }.merging(got) { $1 }
    }

    func settle(_ body: SettlementBody, key: String) async throws {
        let _: API.Empty = try await api.send("POST", "/splits/settlements", body: body, key: key)
    }

    func createGroup(name: String, type: GroupType, currency: String, people: [Friend], names: [String]) async throws -> SplitGroup {
        nonisolated struct Body: Encodable, Sendable { nonisolated struct M: Encodable, Sendable { var userId: String?; var displayName: String }
            var name: String; var type: GroupType; var defaultCurrency: String; var simplifyDebts = true; var members: [M] }
        let r: OneGroup = try await api.send("POST", "/splits/groups", body: Body(
            name: name, type: type, defaultCurrency: currency,
            members: people.map { .init(userId: $0.userId, displayName: $0.displayName) } + names.map { .init(displayName: $0) }))
        withAnimation(Motion.page) { groups.insert(r.group, at: 0) }
        refreshSoon()
        return r.group
    }

    /// The link that joins as one person who was added by name.
    func personalInvite(_ user: String, in group: String) async throws -> URL {
        nonisolated struct R: Decodable, Sendable { nonisolated struct I: Decodable, Sendable { var code: String }; var invite: I }
        let r: R = try await api.send("POST", "/splits/groups/\(group)/members/\(user)/invite", body: [String: String]())
        return joinLink(r.invite.code)
    }

    /// Keeps what was scanned, with its photo, and says which expense it became.
    @discardableResult func keepBill(_ scan: Scan, photo: Data, key: String = UUID().uuidString) async throws -> String {
        nonisolated struct B: Encodable, Sendable { var scan: Scan; var image: String }
        nonisolated struct R: Decodable, Sendable { nonisolated struct I: Decodable, Sendable { var id: String }; var bill: I }
        let r: R = try await api.send("POST", "/splits/bills", body: B(scan: scan, image: "data:image/jpeg;base64,\(photo.base64EncodedString())"), key: key)
        return r.bill.id
    }
    func link(bill: String, to expense: String) async throws { let _: API.Empty = try await api.send("PATCH", "/splits/bills/\(bill)", body: ["expenseId": expense]) }

    func addMember(_ name: String, userId: String? = nil, to group: String) async throws {
        nonisolated struct Body: Encodable, Sendable { var userId: String?; var displayName: String }
        let _: API.Empty = try await api.send("POST", "/splits/groups/\(group)/members", body: Body(userId: userId, displayName: name))
        await refresh()
    }

    // MARK: Contacts

    func findContacts() async throws {
        let people = try await FoundContacts.read()
        nonisolated struct R: Decodable, Sendable { var matches: [FoundContacts.Match] }
        let hashes = FoundContacts.hashes(people)
        let r: R? = hashes.isEmpty ? nil : try await api.send("POST", "/splits/contacts/match", body: ["hashes": hashes])
        contacts = FoundContacts(people, matches: r?.matches ?? [])
    }
    /// A contact with the name of someone you already split with is that person, not a second one.
    func known(_ c: ContactPick) -> ContactPick {
        guard c.userId == nil, let f = people.first(where: { $0.displayName.localizedCaseInsensitiveCompare(c.name) == .orderedSame }) else { return c }
        var c = c; c.userId = f.userId; c.avatarUrl = f.avatarUrl; return c
    }
    /// Whoever you picked, ready to split with: someone not on SplitEco is added by name first.
    func meet(_ c: ContactPick) async throws -> String {
        if let id = c.userId { met[id] = c.name; return id }
        nonisolated struct R: Decodable, Sendable { var friend: Friend }
        let r: R = try await api.send("POST", "/splits/friends", body: ["displayName": c.name])
        met[r.friend.userId] = r.friend.displayName
        addedFriends.append(r.friend)
        return r.friend.userId
    }

    func update(group: String, name: String? = nil, simplify: Bool? = nil) async throws {
        nonisolated struct Body: Encodable, Sendable { var name: String?; var simplifyDebts: Bool? }
        let _: API.Empty = try await api.send("PATCH", "/splits/groups/\(group)", body: Body(name: name, simplifyDebts: simplify))
        await refresh()
    }

    /// Someone added by name is this friend: what they paid and owe in the group becomes the friend's.
    func match(_ person: String, to friend: String, in group: String) async throws {
        let _: API.Empty = try await api.send("POST", "/splits/groups/\(group)/people/\(person)/friend", body: ["friendUserId": friend])
        await refresh()
    }
    nonisolated struct Given: Decodable, Sendable { var status: String; var phone: String? }
    /// Whoever verifies this number becomes this person; at once when somebody already has it.
    func give(_ person: String, number: String, in group: String) async throws -> Given {
        let r: Given = try await api.send("PUT", "/splits/groups/\(group)/people/\(person)/phone", body: ["phone": number])
        if r.status == "joined" { await refresh() }
        return r
    }

    func remove(_ user: String, from group: String) async throws { try await api.delete("/splits/groups/\(group)/members/\(user)"); await refresh() }
    func deleteGroup(_ id: String) async throws { try await api.delete("/splits/groups/\(id)"); withAnimation(Motion.page) { groups.removeAll { $0.id == id } }; refreshSoon() }
    func removeFriend(_ id: String) async throws { try await api.delete("/splits/friends/\(id)"); addedFriends.removeAll { $0.userId == id }; refreshSoon() }

    func ensurePersonal() async throws -> SplitGroup {
        if let personal { return personal }
        let r: OneGroup = try await api.send("POST", "/splits/personal", body: [String: String]())
        groups.append(r.group)
        return r.group
    }

    func remind(_ id: String, cents: Int, currency: String, group: String? = nil, note: String? = nil) async throws -> Bool {
        nonisolated struct Body: Encodable, Sendable { var toUserId: String; var groupId: String?; var amountCents: Int; var currency: String; var note: String? }
        nonisolated struct R: Decodable, Sendable { var sent: Bool }
        let r: R = try await api.send("POST", "/splits/reminders", body: Body(toUserId: id, groupId: group, amountCents: cents, currency: currency, note: note))
        return r.sent
    }

    func markRead() async {
        guard unread > 0 else { return }
        withAnimation { unread = 0 }
        let _: API.Empty? = try? await api.send("POST", "/splits/notifications/read", body: ["all": true])
    }

    func rename(_ name: String) async throws {
        let r: Profile = try await api.send("PATCH", "/v1/auth/profile", body: ["displayName": name])
        me = r.user
        refreshSoon()
    }

    /// Forget first: it removes what is only yours, and needs you still signed in.
    func deleteAccount() async throws { let _: API.Empty = try await api.send("POST", "/splits/account/forget", body: [String: String]()); let _: API.Empty = try await api.send("DELETE", "/v1/auth/profile", body: ["confirm": "DELETE"]); outbox.forget(); await signOut(remote: false) }

    func setUpi(_ upi: String?) async throws {
        nonisolated struct Body: Encodable, Sendable { var upiId: String?
            enum K: CodingKey { case upiId }
            func encode(to e: Encoder) throws { var c = e.container(keyedBy: K.self); try c.encode(upiId, forKey: .upiId) } }
        let _: API.Empty = try await api.send("PUT", "/splits/payment-handles/\(myId)", body: Body(upiId: upi))
        handles[myId] = upi
    }

    func say(_ text: String, undo: (() -> Void)? = nil) { withAnimation(Motion.menu) { toast = Toast(text: text, undo: undo) } }
    private func fail(_ text: String) { withAnimation(Motion.menu) { toast = Toast(text: text, failed: true) } }
    func say(_ error: Error) {
        if error is CancellationError { return }
        Haptics.error()
        withAnimation(Motion.menu) { toast = Toast(text: (error as? APIError)?.message ?? "Something went wrong. Try again.", failed: true) }
    }
}
