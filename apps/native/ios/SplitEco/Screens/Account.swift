import SwiftUI
import UniformTypeIdentifiers

extension View {
    /// Account pages: grouped lists on a tinted page.
    func groupedPage(_ title: String? = nil) -> some View { modifier(GroupedPage(title: title)) }
}
private struct GroupedPage: ViewModifier {
    var title: String?
    func body(content: Content) -> some View {
        content.listStyle(.insetGrouped).scrollContentBackground(.hidden).background(Color.grouped).tint(Color.ink)
            .contentMargins(.bottom, 24, for: .scrollContent)
            .navigationTitle(title ?? "Account").navigationBarTitleDisplayMode(title == nil ? .large : .inline)
    }
}
extension Color { static let toggle = Color(0x14161A, 0x86868C) } // A white track would swallow the white knob in dark.

struct Account: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @AppStorage("appearance") private var appearance = Appearance.system
    @State private var leaving = false

    var body: some View {
        List {
            Group {
                Section {
                    link(.profile) {
                        HStack(spacing: 14) {
                            Avatar(id: store.myId, name: store.me?.displayName ?? "", url: store.me?.avatarUrl, size: 56)
                            VStack(alignment: .leading, spacing: 2) { Text(store.me?.displayName ?? "Your name").font(.title3.weight(.semibold)); if let e = store.me?.email { Text(e).font(.subheadline).foregroundStyle(Color.muted).lineLimit(1) } }
                        }
                        .padding(.vertical, 4)
                    }
                }
                Section("Payments") {
                    row(.upi, "UPI ID", "building.columns", store.handles[store.myId])
                    Button { nav.compose(.settle(group: nil, person: nil)) } label: { Label("Settle all balances", systemImage: "arrow.left.arrow.right") }
                }
                Section("Your money") {
                    row(.all, "All expenses", "doc.text")
                    row(.budgets, "Budgets", "gauge.with.needle")
                    row(.recurring, "Recurring expenses", "repeat")
                    row(.bills, "Bills", "camera")
                    row(.importing, "Import a group (CSV)", "square.and.arrow.down")
                    Button { nav.joining = true } label: { Label("Join a group", systemImage: "person.badge.key") }
                }
                Section("Preferences") {
                    row(.look, "Appearance", "sun.max", appearance.label)
                    row(.alerts, "Notifications", "bell")
                    row(.connectors, "AI connectors", "sparkles")
                }
                Section {
                    Link(destination: URL(string: "https://spliteco.app/privacy")!) { Label("Privacy", systemImage: "hand.raised") }
                    Link(destination: URL(string: "https://spliteco.app/terms")!) { Label("Terms", systemImage: "text.document") }
                }
                Section {
                    Button("Log out", role: .destructive) { leaving = true }.frame(maxWidth: .infinity).foregroundStyle(Color.owe)
                        .confirmationDialog("Log out of SplitEco?", isPresented: $leaving, titleVisibility: .visible) { Button("Log out", role: .destructive) { Task { await store.signOut() } } } message: {
                            let n = store.sendings.filter { $0.saved == nil && !$0.gone }.count
                            if n > 0 { Text(n == 1 ? "One split isn't saved yet. It stays on this phone and goes out when you sign in again." : "\(n) splits aren't saved yet. They stay on this phone and go out when you sign in again.") }
                        }
                }
            }
            .listRowBackground(Color.cell)
        }
        .groupedPage()
    }
    private func link<L: View>(_ p: Route.Place, @ViewBuilder _ label: () -> L) -> some View { NavigationLink(value: Route(place: p, from: "account"), label: label) }
    private func row(_ p: Route.Place, _ title: String, _ symbol: String, _ value: String? = nil) -> some View {
        link(p) { LabeledContent { if let value { Text(value).foregroundStyle(Color.muted).lineLimit(1) } } label: { Label(title, systemImage: symbol) } }
    }
}

struct ProfilePage: View {
    @Environment(Store.self) private var store
    @AppStorage("defaultCurrency") private var currency = Currency.preferred
    @State private var name = ""
    @State private var deleting = false
    @State private var typed = ""
    var body: some View {
        Form {
            Group {
                Section { HStack { Spacer(); Avatar(id: store.myId, name: store.me?.displayName ?? "", url: store.me?.avatarUrl, size: 88); Spacer() } }.listRowBackground(Color.clear)
                Section("Name") { TextField("Your name", text: $name).submitLabel(.done).onSubmit(save) }
                if let e = store.me?.email { Section("Email") { Text(e).foregroundStyle(Color.muted).textSelection(.enabled) } }
                Section { Picker("Currency", selection: $currency) { ForEach(Currency.all, id: \.self) { Text("\($0) (\(Currency.symbol($0)))").tag($0) } }.onChange(of: currency) { Haptics.tick() } } footer: { Text("Used for new groups, and shown first when you have balances in several.") }
                Section { Button("Delete account", role: .destructive) { deleting = true }.foregroundStyle(Color.owe) } footer: { Text("Your profile, notifications, UPI ID and saved bills are removed. Expenses you share stay in those groups under \u{201c}Deleted user\u{201d} so balances still add up. This can't be undone.") }
            }
            .listRowBackground(Color.cell)
        }
        .groupedPage("Your profile")
        .toolbar { if name.trimmingCharacters(in: .whitespaces) != store.me?.displayName ?? "", !name.isEmpty { Button("Save", action: save).fontWeight(.semibold) } }
        .onAppear { name = store.me?.displayName ?? "" }
        .alert("Delete your account?", isPresented: $deleting) {
            TextField("Type delete", text: $typed).textInputAutocapitalization(.never)
            Button("Cancel", role: .cancel) { typed = "" }
            Button("Delete account", role: .destructive) {
                guard typed.lowercased() == "delete" else { store.say("Type delete to confirm"); return }
                Task { do { try await store.deleteAccount() } catch { store.say(error) } }
            }
        } message: { Text("This can't be undone. Type delete to confirm.") }
    }
    private func save() {
        let n = name.trimmingCharacters(in: .whitespaces)
        guard !n.isEmpty, n != store.me?.displayName else { return }
        Task { do { try await store.rename(n); Haptics.success(); store.say("Name saved") } catch { store.say(error) } }
    }
}

struct UpiPage: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var upi = ""
    @State private var problem: String?
    var body: some View {
        Form {
            Section {
                TextField("name@bank", text: $upi).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done).onSubmit(save)
            } footer: { Text(problem ?? "Friends who owe you see this when they settle up.").foregroundStyle(problem == nil ? Color.muted : .owe) }
                .listRowBackground(Color.cell)
        }
        .groupedPage("UPI ID")
        .toolbar { Button("Save", action: save).fontWeight(.semibold) }
        .onAppear { upi = store.handles[store.myId] ?? "" }
    }
    private func save() {
        let u = upi.trimmingCharacters(in: .whitespaces)
        guard u.isEmpty || u.wholeMatch(of: #/[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}/#) != nil else { Haptics.error(); problem = "A UPI ID looks like name@bank"; return }
        Task { do { try await store.setUpi(u.isEmpty ? nil : u); Haptics.success(); store.say(u.isEmpty ? "UPI ID removed" : "UPI ID saved"); dismiss() } catch { store.say(error) } }
    }
}

struct BudgetsPage: View {
    @Environment(Store.self) private var store
    @State private var budgets: [Budget]?
    @State private var failed = false
    @State private var editing: String?
    @State private var typed = ""
    private nonisolated struct R: Decodable, Sendable { var budgets: [Budget] }
    private let order = ["all", "food", "groceries", "transport", "utilities", "entertainment", "lodging", "general"]
    private var currency: String { store.balances?.overallBalances.lead?.currency ?? Currency.preferred }
    private func label(_ c: String) -> String { c == "all" ? "Everything" : Category(rawValue: c)?.label ?? c }

    var body: some View {
        let mine = (budgets ?? []).filter { $0.currency == currency }.sorted { order.firstIndex(of: $0.category) ?? 9 < order.firstIndex(of: $1.category) ?? 9 }
        let rows = spendRows(store.counted, me: store.myId, currency: currency)
        List {
            Group {
            if budgets != nil {
                if !mine.isEmpty {
                    Section(Date.now.formatted(.dateTime.month(.wide))) {
                        ForEach(mine) { b in
                            Button { typed = Amount.text(b.limitCents); editing = b.category } label: { meter(b, budgetUse(rows, category: b.category, limit: b.limitCents)) }
                                .swipeActions(allowsFullSwipe: false) { Button("Delete", systemImage: "trash", role: .destructive) { change { try await store.api.delete("/splits/budgets", ["category": b.category, "currency": currency]) } }.tint(Color(hex: 0xB3261E)) }
                        }
                    }
                }
                Section {
                    Menu { ForEach(order.filter { c in !mine.contains { $0.category == c } }, id: \.self) { c in Button(label(c)) { typed = ""; editing = c } } } label: { Label("Add a budget", systemImage: "plus").frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(.rect) }
                } footer: { Text("A monthly limit on your own share. Only you see it.") }
            } else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } }.listRowBackground(Color.clear) }
            else { ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear) }
            }
            .listRowBackground(Color.cell)
        }
        .groupedPage("Budgets")
        .task { await load() }
        .alert(editing.map(label) ?? "", isPresented: Binding { editing != nil } set: { if !$0 { editing = nil } }) {
            TextField("Limit for a month", text: $typed).keyboardType(.decimalPad)
            Button("Cancel", role: .cancel) {}
            Button("Save") { [editing] in
                guard let c = editing else { return }
                guard let l = budgetLimit(typed) else { store.say("Type a limit, like 6000"); Haptics.error(); return }
                let b = Budget(category: c, currency: currency, limitCents: l)
                change { let _: API.Empty = try await store.api.send("PUT", "/splits/budgets", body: b); Haptics.success() }
            }
        }
    }
    private func meter(_ b: Budget, _ u: BudgetUse) -> some View {
        HStack(spacing: 12) {
            if let c = Category(rawValue: b.category), b.category != "all" { CategoryDisc(category: c, size: 38) } else { BrandCoin(gap: 0, size: 26).frame(width: 38, height: 38) }
            VStack(alignment: .leading, spacing: 6) {
                HStack { Text(label(b.category)).fontWeight(.semibold); Spacer(); Text("\(u.spent.moneyWhole(currency)) of \(u.limit.moneyWhole(currency))").font(.subheadline).foregroundStyle(Color.muted).monospacedDigit() }
                Capsule().fill(Color.raised).frame(height: 8).overlay(alignment: .leading) { GeometryReader { g in Capsule().fill(u.limit > 0 && Double(u.spent) / Double(u.limit) > 0.9 ? Color.owe : .ink).frame(width: g.size.width * u.fraction) } }
                Text(u.over > 0 ? "Over by \(u.over.moneyWhole(currency))" : "\((u.limit - u.spent).moneyWhole(currency)) left").font(.footnote).foregroundStyle(u.over > 0 ? Color.owe : .muted)
            }
        }
        .foregroundStyle(Color.ink).padding(.vertical, 6).accessibilityElement(children: .combine)
    }
    private func load() async { do { let r: R = try await store.api.get("/splits/budgets"); withAnimation(Motion.page) { budgets = r.budgets } } catch is CancellationError {} catch { failed = budgets == nil } }
    private func change(_ f: @escaping () async throws -> Void) { Task { do { try await f() } catch { store.say(error) }; await load() } }
}

struct RecurringPage: View {
    @Environment(Store.self) private var store
    @State private var rules: [RecurringRule]?
    @State private var failed = false
    private nonisolated struct R: Decodable, Sendable { var rules: [RecurringRule] }
    private nonisolated struct Change: Encodable, Sendable { var active: Bool }
    var body: some View {
        List {
            if let rules {
                if rules.isEmpty { EmptyNote(title: "Nothing repeats yet", note: "Pick Repeat when you add an expense and it adds itself each time.").listRowBackground(Color.clear) }
                ForEach(rules) { r in
                    Toggle(isOn: Binding { r.active } set: { v in change { let _: API.Empty = try await store.api.send("PATCH", "/splits/recurring/\(r.id)", body: Change(active: v)) } }) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("\(r.description) · \(r.amountCents.moneyShort(r.currency))").foregroundStyle(Color.ink)
                            Text("\(Cadence.label(r.cadence))\(store.group(r.groupId).map { " · \($0.name)" } ?? "") · \(r.active ? "next \(Day.label(Day.date(r.nextRunDate)))" : "paused")").font(.footnote).foregroundStyle(Color.muted)
                        }
                    }
                    .tint(.toggle)
                    .swipeActions(allowsFullSwipe: false) { Button("Delete", systemImage: "trash", role: .destructive) { Haptics.delete(); change { try await store.api.delete("/splits/recurring/\(r.id)") } }.tint(Color(hex: 0xB3261E)) }
                    .listRowBackground(Color.cell)
                }
            } else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } }.listRowBackground(Color.clear) }
            else { ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear) }
        }
        .groupedPage("Recurring expenses").task { await load() }
    }
    private func load() async { do { let r: R = try await store.api.get("/splits/recurring"); withAnimation(Motion.page) { rules = r.rules } } catch is CancellationError {} catch { failed = rules == nil } }
    private func change(_ f: @escaping () async throws -> Void) { Task { do { try await f() } catch { store.say(error) }; await load() } }
}

struct BillsPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @State private var bills: [Bill]?
    @State private var failed = false
    private nonisolated struct R: Decodable, Sendable { var bills: [Bill] }
    var body: some View {
        List {
            if let bills {
                if bills.isEmpty { EmptyNote(title: "No bills yet", note: "Receipts you scan are kept here until you split them.").listRowBackground(Color.clear) }
                ForEach(bills) { b in
                    Button { if let e = b.expenseId { nav.push(.expense(e), from: "bills") } else { nav.compose(.bill(b)) } } label: {
                        HStack(spacing: 12) {
                            CategoryDisc(category: b.scan.receipt?.category ?? .general, size: 38)
                            VStack(alignment: .leading, spacing: 2) { Text(b.merchant ?? b.summary).foregroundStyle(Color.ink).lineLimit(1); Text(b.expenseId != nil ? "Split" : "Not split yet").font(.footnote).foregroundStyle(Color.muted) }
                            Spacer(); if let t = b.totalCents { Text(t.moneyShort(b.currency ?? Currency.preferred)).monospacedDigit().foregroundStyle(Color.ink) }
                        }
                    }
                    .swipeActions(allowsFullSwipe: false) { Button("Delete", systemImage: "trash", role: .destructive) { Haptics.delete(); Task { do { try await store.api.delete("/splits/bills/\(b.id)") } catch { store.say(error) }; await load() } }.tint(Color(hex: 0xB3261E)) }
                    .listRowBackground(Color.cell)
                }
            } else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } }.listRowBackground(Color.clear) }
            else { ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.clear) }
        }
        .groupedPage("Bills").task(id: nav.adding) { if nav.adding == nil { await load() } }
    }
    private func load() async { do { let r: R = try await store.api.get("/splits/bills"); withAnimation(Motion.page) { bills = r.bills } } catch is CancellationError {} catch { failed = bills == nil } }
}

struct ImportPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @State private var choosing = false
    @State private var csv: String?
    @State private var name = ""
    @State private var preview: Preview?
    /// Column name in the file → "me", a friend's id, or "" for someone new.
    @State private var who: [String: String] = [:]
    @State private var busy = false
    private nonisolated struct Preview: Decodable, Sendable { var members: [String]; var expenseCount: Int; var paymentCount: Int; var warnings: [String] }
    private nonisolated struct P: Decodable, Sendable { var preview: Preview }
    private nonisolated struct Done: Decodable, Sendable { var group: SplitGroup; var expensesImported: Int }
    private nonisolated struct Ask: Encodable, Sendable { var csv: String; var dryRun: Bool?; var groupName: String?; var mapping: [String: To]? }
    private nonisolated struct To: Encodable, Sendable { var kind: String; var userId: String? }

    var body: some View {
        Form {
            Group {
                Section { Button("Choose a CSV file", systemImage: "doc.badge.plus") { choosing = true } } footer: { Text("In Splitwise, open the group on the web and pick Export as spreadsheet.") }
                if let p = preview {
                    Section("Group name") { TextField("Name", text: $name) }
                    Section {
                        ForEach(p.members, id: \.self) { m in
                            Picker(m, selection: Binding { who[m] ?? "" } set: { who[m] = $0 }) { Text("Someone new").tag(""); Text("Me").tag("me"); ForEach(store.people) { Text($0.displayName).tag($0.userId) } }
                        }
                    } header: { Text("Who is who") } footer: { Text("\(count(p.expenseCount, "expense")) and \(count(p.paymentCount, "payment"))" + (p.warnings.isEmpty ? "" : "\n" + p.warnings.joined(separator: "\n"))) }
                    Section { Button(busy ? "Importing…" : "Import") { run() }.disabled(busy || who.values.filter { $0 == "me" }.count != 1 || name.isEmpty) }
                }
            }
            .listRowBackground(Color.cell)
        }
        .groupedPage("Import a group")
        .fileImporter(isPresented: $choosing, allowedContentTypes: [.commaSeparatedText, .plainText]) { r in
            guard case .success(let u) = r else { return }
            let ok = u.startAccessingSecurityScopedResource(); defer { if ok { u.stopAccessingSecurityScopedResource() } }
            guard let t = try? String(contentsOf: u, encoding: .utf8) else { store.say("That file couldn't be read"); return }
            csv = t; name = u.deletingPathExtension().lastPathComponent
            Task {
                do {
                    let r: P = try await store.api.send("POST", "/splits/import/splitwise", body: Ask(csv: t, dryRun: true))
                    for m in r.preview.members { who[m] = m.lowercased() == store.me?.displayName?.lowercased() ? "me" : store.people.first { $0.displayName.lowercased() == m.lowercased() }?.userId ?? "" }
                    withAnimation(Motion.page) { preview = r.preview }
                } catch { store.say(error) }
            }
        }
    }
    private func run() {
        guard let csv else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                let r: Done = try await store.api.send("POST", "/splits/import/splitwise", body: Ask(csv: csv, groupName: name, mapping: who.mapValues { $0 == "me" ? To(kind: "me") : $0.isEmpty ? To(kind: "new") : To(kind: "user", userId: $0) }))
                await store.refresh(); Haptics.success()
                nav.paths[nav.tab] = []; nav.tab = .groups; nav.paths[.groups] = [Route(place: .group(r.group.id), from: "list")]
                if !r.group.unjoined.isEmpty { nav.paths[.groups]?.append(Route(place: .matching(r.group.id), from: "import")) }
                store.say("\(count(r.expensesImported, "expense")) imported")
            } catch { store.say(error) }
        }
    }
}

struct AppearancePage: View {
    @AppStorage("appearance") private var appearance = Appearance.system
    var body: some View {
        List {
            Section {
                ForEach(Appearance.allCases) { a in
                    Button { if appearance != a { Haptics.tick(); appearance = a } } label: {
                        HStack { Text(a.label).foregroundStyle(Color.ink); Spacer(); if appearance == a { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(Color.ink) } }.contentShape(.rect)
                    }
                    .accessibilityAddTraits(appearance == a ? .isSelected : [])
                }
            } footer: { Text("System follows the phone's own setting.") }
                .listRowBackground(Color.cell)
        }
        .groupedPage("Appearance")
    }
}

struct AlertsPage: View {
    @Environment(Store.self) private var store
    @State private var on: [String: Bool]?
    private nonisolated struct R: Codable, Sendable { var preferences: [String: Bool] }
    private let rows = [("expense_added", "New expenses"), ("payment_recorded", "Payments"), ("comment_added", "Comments"), ("reminder", "Settle-up reminders"), ("monthly_summary", "Monthly summary")]
    private var push: Push { .shared }
    var body: some View {
        List {
            if push.ready {
                Section {
                    Toggle("Notifications on this phone", isOn: Binding { push.on } set: { v in Task { await push.turn(on: v, store.api) } }).disabled(push.blocked).tint(.toggle)
                    if push.blocked { Link("Open Settings", destination: URL(string: UIApplication.openNotificationSettingsURLString)!).foregroundStyle(Color.ink) }
                } footer: { if push.blocked { Text("They're turned off for SplitEco in your phone's settings.") } }
                    .listRowBackground(Color.cell)
            }
            Section {
                ForEach(rows, id: \.0) { id, label in
                    Toggle(label, isOn: Binding { on?[id] ?? true } set: { v in
                        let before = on
                        on?[id] = v
                        Task { do { let r: R = try await store.api.send("PUT", "/splits/notification-preferences", body: ["preferences": [id: v]]); on = r.preferences } catch { on = before; store.say(error) } }
                    })
                    .disabled(on == nil).tint(.toggle)
                }
            } footer: { Text("These cover every device you're signed in on.") }
                .listRowBackground(Color.cell)
        }
        .groupedPage("Notifications")
        .task { do { let r: R = try await store.api.get("/splits/notification-preferences"); on = r.preferences } catch is CancellationError {} catch { store.say(error) } }
    }
}

struct ConnectorsPage: View {
    @Environment(Store.self) private var store
    var body: some View {
        List {
            Section {
                Link(destination: URL(string: "https://spliteco.app/account")!) { Label("Set up on the website", systemImage: "safari") }
            } footer: { Text("Connect Claude or another assistant to add expenses and check balances for you. Connecting and disconnecting happens on the SplitEco website for now.") }
                .listRowBackground(Color.cell)
        }
        .groupedPage("AI connectors")
    }
}

private func count(_ n: Int, _ what: String) -> String { "\(n) \(what)" + (n == 1 ? "" : "s") }
