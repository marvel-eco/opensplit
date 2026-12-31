import SwiftUI

struct Groups: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    enum Filter: String, CaseIterable { case all = "All", owed = "You're owed", owe = "You owe" }
    @State private var filter = Filter.all

    var body: some View {
        let shown = store.sharedGroups.filter { g in
            let c = store.balance(of: g.id).lead?.amountCents ?? 0
            return filter == .all || (filter == .owed ? c > 0 : c < 0)
        }
        List {
            Gate(empty: store.sharedGroups.isEmpty) {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(Filter.allCases, id: \.self) { f in
                            Button(f.rawValue) { if filter != f { Haptics.tick(); withAnimation(Motion.page) { filter = f } } }
                                .buttonStyle(ChipStyle(on: filter == f)).accessibilityAddTraits(filter == f ? .isSelected : [])
                        }
                    }
                    .padding(.horizontal, 20)
                }
                .scrollIndicators(.hidden).padding(.vertical, 4).plainRow(0)
                ForEach(shown) { g in
                    RouteLink(place: .group(g.id), from: "list") { row(g) }.plainRow()
                }
                if shown.isEmpty { Text("No groups here.").font(.subheadline).foregroundStyle(Color.muted).frame(maxWidth: .infinity).padding(.vertical, 40).plainRow() }
            }
        }
        .listStyle(.plain)
        .mainPage()
        .navigationTitle("Groups")
        .toolbar { Button("Create group", systemImage: "person.2.badge.plus") { nav.newGroup = true } }
    }

    private func row(_ g: SplitGroup) -> some View {
        HStack(alignment: .top, spacing: 14) {
            GroupTile(type: g.type, size: 50)
            VStack(alignment: .leading, spacing: 2) {
                Text(g.name).foregroundStyle(Color.ink).lineLimit(2)
                if let m = store.balance(of: g.id).lead {
                    Text("\(m.amountCents > 0 ? "you are owed" : "you owe") \(Text(m.amountCents.moneyShort(m.currency)).bold())").font(.subheadline).foregroundStyle(Color.money(m.amountCents))
                    ForEach(Array(store.pairs(in: g.id).prefix(2).enumerated()), id: \.offset) { _, p in
                        let c = p.money.amountCents
                        Text("\(c > 0 ? "\(store.first(p.id)) owes you" : "You owe \(store.first(p.id))") \(Text(c.moneyShort(p.money.currency)).foregroundStyle(Color.money(c)))").font(.footnote).foregroundStyle(Color.muted)
                    }
                } else { Text("settled up").font(.subheadline).foregroundStyle(Color.muted) }
            }
            .monospacedDigit()
            Spacer(minLength: 0)
        }
        .padding(.vertical, 10).accessibilityElement(children: .combine)
    }
}

/// A chip: one of a filter's choices, or something to do.
struct ChipStyle: ButtonStyle {
    var on = false
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.subheadline.weight(.medium)).lineLimit(1)
            .foregroundStyle(on ? Color.onAction : .ink)
            .padding(.horizontal, 15).frame(minHeight: 36)
            .background(on ? Color.action : .card, in: .capsule)
            .scaleEffect(c.isPressed ? 0.95 : 1).animation(Motion.snap, value: c.isPressed)
            .frame(minHeight: 44).contentShape(.rect)
    }
}

/// An expense in a list: swipe right to add it again, left to delete, hold for everything.
/// One that is still being saved says so, and can't be opened yet.
struct FeedRow: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var expense: Expense
    var from: String
    var other: String?
    var body: some View {
        let sent = store.sending(expense.id), new = sent.map { !$0.change && $0.saved == nil } ?? false
        VStack(alignment: .leading, spacing: 0) {
            RouteLink(place: .expense(expense.id), from: from) { ExpenseRow(expense: expense, other: other, sent: sent, ticked: store.ticked.contains(expense.id)) }.disabled(new)
            if let sent, sent.state != .saving {
                HStack(spacing: 8) {
                    // What the server refused would be refused again as it is.
                    if sent.state == .waiting { Button("Try again") { Haptics.tick(); store.outbox.retry(sent.id) }.buttonStyle(ChipStyle(on: true)) }
                    if sent.saved == nil {
                        Button("Open it") { nav.compose(.unsent(sent, server: store.server(sent.row.id))) }.buttonStyle(ChipStyle(on: sent.state == .refused))
                        Button("Discard") { Haptics.delete(); store.outbox.discard(sent.id) }.buttonStyle(ChipStyle())
                    }
                }
                .minimumScaleFactor(0.8).padding(.leading, 40).padding(.bottom, 8).transition(.opacity)
            }
        }
        .contextMenu {
            if !new {
                Button("Open", systemImage: "doc.text") { nav.push(.expense(expense.id), from: from) }
                Button("Edit", systemImage: "pencil") { nav.compose(.edit(expense)) }
                Button("Add again", systemImage: "repeat") { nav.compose(.again(expense)) }
                Button("Delete", systemImage: "trash", role: .destructive) { store.delete(expense) }
            }
        }
        .swipeActions(edge: .leading, allowsFullSwipe: true) {
            if !expense.isOpen, !new { Button("Add again", systemImage: "repeat") { nav.compose(.again(expense)) }.tint(.raised) }
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button("Delete", systemImage: "trash", role: .destructive) { if new, let sent { Haptics.delete(); store.outbox.discard(sent.id) } else { store.delete(expense) } }.tint(Color(hex: 0xB3261E))
        }
        .plainRow()
        .listRowBackground(store.fresh == expense.id ? Color.owed.opacity(0.14) : .clear)
        .onAppear { store.onScreen.insert(expense.id) }
        .onDisappear { store.onScreen.remove(expense.id) }
    }
}

/// Expenses and payments, newest first, under their months. What this phone is still saving is among them.
struct Feed: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var expenses: [Expense]
    var payments: [Settlement] = []
    var from: String
    /// Whose page this is on, if it is someone's.
    var other: String?
    var body: some View {
        ForEach(months(Entry.sorted(expenses, payments)), id: \.0) { month, items in
            Section {
                ForEach(items) { e in
                    switch e {
                    case .expense(let x): FeedRow(expense: x, from: from, other: other)
                    case .payment(let s): payment(s).plainRow()
                    }
                }
            } header: { ListHeading(month).padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()).background(Color.page) }
        }
        if expenses.isEmpty, payments.isEmpty { EmptyNote(title: "No expenses yet", note: "Add the first one. It takes about ten seconds.").plainRow() }
    }
    private func payment(_ s: Settlement) -> some View {
        HStack(spacing: 12) {
            let day = Day.date(s.settledAt)
            VStack(spacing: 0) { Text(day.formatted(.dateTime.month(.abbreviated))).font(.caption); Text(day.formatted(.dateTime.day())).font(.body.weight(.semibold)).monospacedDigit() }.foregroundStyle(Color.muted).frame(minWidth: 28)
            BrandCoin(gap: 0, size: 24).frame(width: 42, height: 42).background(Color.card, in: .circle)
            Ends { VStack(alignment: .leading, spacing: 2) {
                Text("\(store.first(s.fromUserId)) paid \(s.toUserId == store.myId ? "you" : store.first(s.toUserId))").foregroundStyle(Color.ink)
                Text("Settled up").font(.footnote).foregroundStyle(Color.muted)
            } } tail: { Text(s.amountCents.moneyShort(s.currency)).font(.body.weight(.semibold)).monospacedDigit().foregroundStyle(Color.ink) }
        }
        .padding(.vertical, 10).accessibilityElement(children: .combine)
    }
}

/// The big picture, name and balance at the top of a group or a person.
struct PageHead<Icon: View, Line: View>: View {
    var name: String
    @ViewBuilder var icon: Icon
    @ViewBuilder var line: Line
    var body: some View {
        VStack(spacing: 10) {
            icon
            VStack(spacing: 3) { Text(name).font(.system(.title, weight: .bold)).foregroundStyle(Color.ink); line.foregroundStyle(Color.ink).monospacedDigit() }
        }
        .multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.top, 4).padding(.bottom, 14).accessibilityElement(children: .combine)
    }
}
struct ChipRow<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        ScrollView(.horizontal) { HStack(spacing: 8) { content }.padding(.horizontal, 20) }.scrollIndicators(.hidden).padding(.bottom, 8).plainRow(0)
    }
}

struct GroupPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var id: String
    @State private var settings = false
    @State private var reminding = false

    var body: some View {
        if let g = store.group(id) {
            let list = store.expenses.filter { $0.groupId == id }, open = list.filter(\.isOpen)
            List {
                PageHead(name: g.name) { GroupTile(type: g.type, size: 68) } line: {
                    let b = store.balance(of: id)
                    if b.isEmpty { Text("You are all settled up in this group.") }
                    ForEach(b, id: \.currency) { m in
                        Text("\(m.amountCents > 0 ? "You are owed" : "You owe") \(Text(m.amountCents.moneyExact(m.currency)).bold().foregroundStyle(Color.money(m.amountCents))) overall")
                            .contentTransition(.numericText(value: Double(m.amountCents))).animation(Motion.roll, value: m.amountCents)
                    }
                }
                .plainRow()
                ChipRow {
                    Button("Settle up") { nav.compose(.settle(group: id, person: nil)) }.buttonStyle(ChipStyle(on: true))
                    if let first = open.first {
                        Button { nav.push(.expense(first.id), from: "group") } label: { HStack(spacing: 7) { LiveDot(); Text("Open split (\(open.count))") } }.buttonStyle(ChipStyle())
                    }
                    if !store.owers(in: id).owers.isEmpty { Button("Remind everyone") { reminding = true }.buttonStyle(ChipStyle()) }
                    Button("Balances") { nav.push(.balances(id)) }.buttonStyle(ChipStyle())
                    Button("Events") { nav.push(.events(id)) }.buttonStyle(ChipStyle())
                    Button("Insights") { nav.push(.insights(group: id)) }.buttonStyle(ChipStyle())
                    Button { settings = true } label: { Label("\(g.members.count)", systemImage: "person.2.fill") }.buttonStyle(ChipStyle()).accessibilityLabel("\(g.members.count) people")
                }
                Feed(expenses: list, payments: store.settlements.filter { $0.groupId == id }, from: "group")
            }
            .listStyle(.plain)
            .mainPage()
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Group settings", systemImage: "gearshape") { settings = true } }
            .sheet(isPresented: $settings) { GroupSettings(id: id).environment(nav).sheetCorners() }
            .sheet(isPresented: $reminding) { RemindEveryone(group: id).sheetCorners() }
        } else { EmptyNote(title: "This group isn't here any more", note: "It may have been deleted.").frame(maxHeight: .infinity).background(Color.page) }
    }
}

struct BalancesPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var id: String
    @State private var detail: GroupBalances?
    @State private var failed = false
    var body: some View {
        List {
            if let g = store.group(id), let detail {
                Section {
                    ForEach(g.members.filter { $0.userId != store.myId }) { m in
                        let t = detail.transfers.first { Set([$0.fromUserId, $0.toUserId]) == [m.userId, store.myId] }
                        let money = t.map { Money(currency: $0.currency, amountCents: $0.toUserId == store.myId ? $0.amountCents : -$0.amountCents) }
                        Button { nav.compose(.settle(group: id, person: m.userId)) } label: {
                            HStack(spacing: 12) { Avatar(id: m.userId, name: m.displayName, url: m.avatarUrl, size: 42); Text(m.displayName).foregroundStyle(Color.ink); Spacer(); Owing(money: money) }
                                .padding(.vertical, 9).contentShape(.rect).accessibilityElement(children: .combine)
                        }
                        .buttonStyle(.row).disabled(money == nil).plainRow()
                    }
                } header: { ListHeading(g.name).padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()) }
                let others = detail.transfers.filter { $0.fromUserId != store.myId && $0.toUserId != store.myId }
                if !others.isEmpty {
                    Section {
                        ForEach(others, id: \.self) { t in
                            HStack { Text("\(store.first(t.fromUserId)) owes \(store.first(t.toUserId))").foregroundStyle(Color.ink); Spacer(); Text(t.amountCents.moneyShort(t.currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink) }.padding(.vertical, 12).plainRow()
                        }
                    } header: { ListHeading("Between the others").padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()) }
                }
            } else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } }.plainRow() }
            else { Skeleton(home: false).plainRow() }
        }
        .listStyle(.plain).mainPage()
        .navigationTitle("Balances").navigationBarTitleDisplayMode(.inline)
        .task(id: store.savedAt) { await load() }
    }
    private func load() async {
        do { let b: GroupBalances = try await store.api.get("/splits/groups/\(id)/balances"); withAnimation(Motion.page) { detail = b } }
        catch is CancellationError {} catch { failed = detail == nil }
    }
}

struct Personal: View {
    @Environment(Store.self) private var store
    var body: some View {
        let list = store.expenses.filter { $0.groupId != nil && $0.groupId == store.personal?.id }
        let month = Day.iso(.now).prefix(7), currency = list.first?.currency ?? store.balances?.overallBalances.lead?.currency ?? Currency.preferred
        let spent = list.filter { $0.currency == currency && $0.expenseDate.hasPrefix(month) }.reduce(0) { $0 + $1.amountCents }
        List {
            Gate {
                Text("Only you see these. \(spent.moneyShort(currency)) in \(Date.now.formatted(.dateTime.month(.wide)))").font(.subheadline).foregroundStyle(Color.muted).padding(.vertical, 6).plainRow()
                Feed(expenses: list, from: "personal")
            }
        }
        .listStyle(.plain).mainPage().navigationTitle("Personal")
    }
}

struct AllExpenses: View {
    @Environment(Store.self) private var store
    var body: some View {
        List { Gate { Feed(expenses: store.expenses, from: "all") } }
            .listStyle(.plain).mainPage().navigationTitle("All expenses").navigationBarTitleDisplayMode(.inline)
    }
}

struct PersonPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var id: String
    @State private var settings = false
    /// The lists on this phone hold the newest hundred, so the rest of what you share is asked for.
    @State private var whole = false
    @State private var sharing: CardFor?
    var body: some View {
        let shared = store.with(id), paid = store.settlements.filter { $0.isBetween(id, store.myId) }
        let loose = withoutGroup(shared, paid, me: store.myId, other: id).map { SplitEco.Money(currency: $0.key, amountCents: $0.value) }.sorted { $0.currency < $1.currency }
        let f = store.people.first { $0.userId == id }, nets = (f?.netBalances ?? []).filter { $0.amountCents != 0 }
        let groups = store.sharedGroups.filter { $0.members.contains { $0.userId == id } }
        List {
            PageHead(name: store.name(id)) { Avatar(id: id, name: store.name(id), url: f?.avatarUrl, size: 72) } line: {
                if nets.isEmpty { Text("You are all settled up.") }
                ForEach(nets, id: \.currency) { m in
                    Text("\(m.amountCents > 0 ? "\(store.first(id)) owes you" : "You owe \(store.first(id))") \(Text(m.amountCents.moneyExact(m.currency)).bold().foregroundStyle(Color.money(m.amountCents))) overall")
                }
            }
            .plainRow()
            if let m = nets.lead {
                ChipRow {
                    Button("Settle up") { nav.compose(.settle(group: nil, person: id)) }.buttonStyle(ChipStyle(on: true))
                    if !id.hasPrefix("usr_") { Button("Share") { sharing = CardFor(person: id) }.buttonStyle(ChipStyle()).accessibilityHint(m.amountCents > 0 ? "Asks \(store.first(id)) to pay" : "Tells \(store.first(id)) you've paid") }
                    else if m.amountCents > 0 { Button("Remind") { remind(m) }.buttonStyle(ChipStyle()) }
                }
            }
            ForEach(store.requests.filter { $0.personUserId == id }) { RequestPanel(request: $0).padding(.bottom, 10).plainRow() }
            if !groups.isEmpty {
                Section {
                    ForEach(groups) { g in
                        let m = store.pairs(in: g.id).first { $0.id == id }?.money
                        RouteLink(place: .group(g.id), from: "person") {
                            HStack(spacing: 12) {
                                GroupTile(type: g.type, size: 42); Text(g.name).foregroundStyle(Color.ink).lineLimit(1); Spacer()
                                Owing(money: m)
                            }
                            .padding(.vertical, 9).accessibilityElement(children: .combine)
                        }
                        .plainRow()
                    }
                    ForEach(loose, id: \.currency) { m in
                        HStack(spacing: 12) {
                            Image(systemName: "person.2").font(.system(size: 17, weight: .semibold)).foregroundStyle(Color.ink).frame(width: 42, height: 42).background(Color.card, in: .circle)
                            Text("Without a group").foregroundStyle(Color.ink); Spacer()
                            Owing(money: m)
                        }
                        .padding(.vertical, 9).accessibilityElement(children: .combine).plainRow()
                    }
                    let sum = (groups.flatMap { store.pairs(in: $0.id) }.filter { $0.id == id }.map(\.money) + loose).reduce(into: [String: Int]()) { $0[$1.currency, default: 0] += $1.amountCents }.filter { $0.value != 0 }
                    if whole || store.expenses.count < 100, sum != Dictionary(nets.map { ($0.currency, $0.amountCents) }, uniquingKeysWith: +) {
                        Text("Overall evens out debts across all your groups, so it can differ from these added up.").font(.footnote).foregroundStyle(Color.muted).padding(.vertical, 8).plainRow()
                    }
                } header: { ListHeading("Shared groups").padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()) }
            }
            Feed(expenses: shared, payments: paid, from: "person", other: id)
        }
        .task(id: store.savedAt) { if (try? await store.fetchWith(id)) != nil { whole = true } }
        .task(id: store.savedAt) { if !id.hasPrefix("usr_") { try? await store.fetchRequests() } }
        .sheet(item: $sharing) { ShareRequest(target: $0).sheetCorners() }
        .listStyle(.plain).mainPage().navigationBarTitleDisplayMode(.inline)
        .toolbar { if store.addedFriends.contains(where: { $0.userId == id }) { Button("Friend settings", systemImage: "gearshape") { settings = true } } }
        .confirmationDialog(store.name(id), isPresented: $settings, titleVisibility: .visible) {
            Button("Remove from friends list", role: .destructive) { Task { do { try await store.removeFriend(id); nav.paths[nav.tab]?.removeLast() } catch { store.say(error) } } }
        } message: { Text("Groups and expenses you share stay as they are.") }
    }
    private func remind(_ m: Money) {
        Task {
            do { if try await store.remind(id, cents: m.amountCents, currency: m.currency) { Haptics.success(); store.say("Reminder sent to \(store.first(id))") } else { store.say("\(store.first(id)) isn't getting reminders") } }
            catch { store.say(error) }
        }
    }
}

/// Expenses and payments in one history, so the numbers above it add up.
nonisolated enum Entry: Identifiable, Sendable {
    case expense(Expense), payment(Settlement)
    var id: String { switch self { case .expense(let e): e.id; case .payment(let s): s.id } }
    var day: Date { switch self { case .expense(let e): Day.date(e.expenseDate); case .payment(let s): Day.date(s.settledAt) } }
    var made: String { switch self { case .expense(let e): e.createdAt; case .payment(let s): s.settledAt } }
    static func sorted(_ e: [Expense], _ s: [Settlement]) -> [Entry] {
        (e.map(Entry.expense) + s.map(Entry.payment)).sorted { ($0.day, $0.made) > ($1.day, $1.made) }
    }
}

nonisolated func months(_ all: [Entry]) -> [(String, [Entry])] {
    var out: [(String, [Entry])] = []
    for e in all {
        let label = e.day.formatted(.dateTime.month(.wide).year())
        if out.last?.0 == label { out[out.count - 1].1.append(e) } else { out.append((label, [e])) }
    }
    return out
}
nonisolated func joinLink(_ code: String) -> URL { URL(string: "https://spliteco.app/join?code=\(code)")! }

struct GroupSettings: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var id: String
    @Environment(Navigator.self) private var nav
    @State private var name = ""
    @State private var leaving = false
    @State private var deleting = false
    @State private var newPerson = ""
    @State private var contacts = false
    var body: some View {
        NavigationStack {
            if let g = store.group(id) {
                Form { Group {
                    Section("Name") { TextField("Group name", text: $name).onSubmit { rename(g) }.submitLabel(.done) }
                    Section("People") {
                        ForEach(g.members) { m in
                            Group {
                                if m.userId.hasPrefix("usr_") { HStack(spacing: 12) { Avatar(id: m.userId, name: m.displayName, url: m.avatarUrl, size: 34); Text(m.userId == store.myId ? "\(m.displayName) (you)" : m.displayName); Spacer() } }
                                else { UnjoinedPerson(id: m.userId, name: m.displayName, group: id) }
                            }
                            .swipeActions(allowsFullSwipe: false) { if m.userId != store.myId { Button("Remove", systemImage: "person.badge.minus", role: .destructive) { run { try await store.remove(m.userId, from: id) } } } }
                        }
                        HStack {
                            TextField("Add someone by name", text: $newPerson).onSubmit(add).submitLabel(.done)
                            if !newPerson.trimmingCharacters(in: .whitespaces).isEmpty { Button("Add", action: add).fontWeight(.semibold).transition(.scale.combined(with: .opacity)) }
                        }
                        .animation(Motion.snap, value: newPerson.isEmpty)
                        Button("Add from your contacts") { contacts = true }.foregroundStyle(Color.ink)
                        ShareLink("Share invite link", item: joinLink(g.inviteCode))
                    }
                    Section { Toggle("Simplify debts", isOn: Binding { g.simplifyDebts } set: { v in run { try await store.update(group: id, simplify: v) } }).tint(.toggle) }
                    footer: { Text("Combines what people owe so the group settles in fewer payments.") }
                    Section {
                        Button("Leave group", role: .destructive) { leaving = true }.foregroundStyle(Color.owe)
                            .confirmationDialog("Leave \u{201c}\(g.name)\u{201d}?", isPresented: $leaving, titleVisibility: .visible) {
                                Button("Leave group", role: .destructive) { run { try await store.remove(store.myId, from: id); dismiss(); nav.paths[nav.tab] = [] } }
                            }
                        if g.createdBy == store.myId {
                            Button("Delete group", role: .destructive) { deleting = true }.foregroundStyle(Color.owe)
                                .confirmationDialog("Delete \u{201c}\(g.name)\u{201d}?", isPresented: $deleting, titleVisibility: .visible) {
                                    Button("Delete group", role: .destructive) { run { try await store.deleteGroup(id); dismiss(); nav.paths[nav.tab] = [] } }
                                } message: { Text("Its expenses go for everyone in it.") }
                        }
                    } footer: { Text("You can leave once you're settled up here.") }
                }.listRowBackground(Color.cell) }
                .scrollContentBackground(.hidden).background(Color.grouped).tint(Color.ink)
                .onAppear { name = g.name }
                .navigationTitle("Group settings").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { rename(g); dismiss() } } }
            }
        }
        .overlay { ToastView() }
        .sheet(isPresented: $contacts) { ContactsSheet(has: inGroup) { c in if !inGroup(c) { run { try await store.addMember(c.name, userId: c.userId, to: id) } } }.sheetCorners() }
    }
    private func inGroup(_ c: ContactPick) -> Bool {
        store.group(id)?.members.contains { m in m.userId == c.userId || (c.userId == nil && m.displayName.localizedCaseInsensitiveCompare(c.name) == .orderedSame) } == true
    }
    private func run(_ work: @escaping () async throws -> Void) { Task { do { try await work() } catch { store.say(error) } } }
    private func rename(_ g: SplitGroup) {
        let n = name.trimmingCharacters(in: .whitespaces)
        if !n.isEmpty, n != g.name { run { try await store.update(group: id, name: n) } }
    }
    private func add() {
        let n = newPerson.trimmingCharacters(in: .whitespaces)
        guard !n.isEmpty else { return }
        newPerson = ""
        run { try await store.addMember(n, to: id); Haptics.success() }
    }
}

struct NewGroup: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var type = GroupType.trip
    @State private var picked: Set<String> = []
    @State private var names: [String] = []
    @State private var typed = ""
    /// Picked from contacts: on SplitEco, but not someone you split with yet.
    @State private var met: [Friend] = []
    @State private var contacts = false
    @State private var busy = false
    @FocusState private var focus: Bool

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    GroupTile(type: type, size: 88).id(type).transition(.scale(scale: 0.6).combined(with: .opacity))
                    TextField("Name the group", text: $name).font(.title2.bold()).multilineTextAlignment(.center).focused($focus).submitLabel(.done)
                    HStack(spacing: 8) {
                        ForEach([GroupType.trip, .home, .couple, .other], id: \.self) { t in
                            Button { Haptics.tick(); withAnimation(Motion.snap) { type = t } } label: {
                                VStack(spacing: 6) { Image(systemName: t.symbol).font(.title3).frame(height: 24); Text(t.label).font(.caption.weight(.semibold)) }
                                    .foregroundStyle(type == t ? Color.onAction : .ink2)
                                    .frame(maxWidth: .infinity, minHeight: 64)
                                    .background(type == t ? Color.action : .card, in: .rect(cornerRadius: 16, style: .continuous))
                            }
                            .buttonStyle(.row).accessibilityAddTraits(type == t ? .isSelected : [])
                        }
                    }
                    VStack(alignment: .leading, spacing: 4) {
                        SectionTitle("Who's in it?")
                        HStack {
                            TextField("Add someone by name", text: $typed).submitLabel(.done).onSubmit(add)
                            if !typed.isEmpty { Button("Add", action: add).fontWeight(.semibold) }
                        }
                        .padding(.horizontal, 16).frame(minHeight: 50).background(Color.card, in: .rect(cornerRadius: 14, style: .continuous)).padding(.vertical, 6)
                        Button { focus = false; contacts = true } label: {
                            HStack(spacing: 12) { Image(systemName: "person.crop.circle.badge.plus").font(.title3).frame(width: 38, height: 38).background(Color.raised, in: .circle); Text("From your contacts"); Spacer() }
                                .foregroundStyle(Color.ink).frame(minHeight: 50).contentShape(.rect)
                        }
                        .buttonStyle(.row)
                        ForEach(met) { f in
                            HStack(spacing: 12) { Avatar(id: f.userId, name: f.displayName, url: f.avatarUrl, size: 38); Text(f.displayName).foregroundStyle(Color.ink); Spacer()
                                IconButton("Remove \(f.displayName)", "xmark.circle.fill") { withAnimation(Motion.page) { met.removeAll { $0 == f } } }.labelStyle(.iconOnly).foregroundStyle(Color.muted) }
                        }
                        ForEach(names, id: \.self) { n in
                            HStack(spacing: 12) { Avatar(id: n, name: n, size: 38); Text(n).foregroundStyle(Color.ink); Spacer()
                                IconButton("Remove \(n)", "xmark.circle.fill") { withAnimation(Motion.page) { names.removeAll { $0 == n } } }.labelStyle(.iconOnly).foregroundStyle(Color.muted) }
                        }
                        ForEach(store.people) { f in
                            let on = picked.contains(f.userId)
                            Button { Haptics.tick(); withAnimation(Motion.snap) { if on { picked.remove(f.userId) } else { picked.insert(f.userId) } } } label: {
                                HStack(spacing: 12) {
                                    Avatar(id: f.userId, name: f.displayName, url: f.avatarUrl, size: 38)
                                    Text(f.displayName).foregroundStyle(Color.ink)
                                    Spacer()
                                    Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title2).foregroundStyle(on ? Color.action : .line).contentTransition(.symbolEffect(.replace))
                                }
                                .frame(minHeight: 50).contentShape(.rect)
                            }
                            .buttonStyle(.row).accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                }
                .padding(20)
            }
            .background(Color.page)
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("New group").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
            .safeAreaInset(edge: .bottom) {
                Button(action: create) { ZStack { Text("Create group").opacity(busy ? 0 : 1); if busy { ProgressView() } } }
                    .buttonStyle(.main).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                    .padding(.horizontal, 20).padding(.vertical, 10).background(Color.page)
            }
            .background(Color.page)
        }
        .overlay { ToastView() }
        .onAppear { focus = true }
        .sheet(isPresented: $contacts) { ContactsSheet(has: has, pick: toggle).sheetCorners() }
    }
    private func has(_ c: ContactPick) -> Bool { if let id = c.userId { picked.contains(id) || met.contains { $0.userId == id } } else { names.contains(c.name) } }
    private func toggle(_ c: ContactPick) {
        let on = has(c)
        if let id = c.userId {
            if store.people.contains(where: { $0.userId == id }) { if on { picked.remove(id) } else { picked.insert(id) } }
            else if on { met.removeAll { $0.userId == id } } else { met.append(Friend(userId: id, displayName: c.name, avatarUrl: c.avatarUrl)) }
        } else if on { names.removeAll { $0 == c.name } } else { names.append(c.name) }
    }
    private func add() {
        let n = typed.trimmingCharacters(in: .whitespaces)
        guard !n.isEmpty, !names.contains(n) else { return }
        withAnimation(Motion.page) { names.append(n); typed = "" }
    }
    private func create() {
        busy = true
        Task {
            defer { busy = false }
            do {
                let g = try await store.createGroup(name: name.trimmingCharacters(in: .whitespaces), type: type, currency: Currency.preferred, people: store.people.filter { picked.contains($0.userId) } + met, names: names)
                Haptics.success()
                dismiss()
                nav.tab = .groups
                nav.paths[.groups] = [Route(place: .group(g.id), from: "list")]
            } catch { store.say(error) }
        }
    }
}
