import SwiftUI

@main struct SplitEcoApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    @State private var store = Store()
    @AppStorage("appearance") private var appearance = Appearance.system
    /// An invite opened from a link, kept until you are signed in.
    @AppStorage("invite") private var invite = ""
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Root()
                .environment(store)
                .environment(\.pitchBlack, appearance == .black)
                .preferredColorScheme(appearance.scheme)
                .tint(.ink)
                .task { await store.launch() }
                .onOpenURL { u in if u.host() == "join" || u.path().hasPrefix("/join") { invite = JoinGroup.code(u.absoluteString) } }
                .onChange(of: phase) { if phase == .active { store.wake() } }
        }
    }
}

struct Root: View {
    @Environment(Store.self) private var store
    var body: some View {
        ZStack {
            Color.page.ignoresSafeArea()
            switch store.phase {
            case .launching: LaunchCoin()
            case .signedOut: Welcome().transition(.opacity)
            case .ready: Main().transition(.opacity)
            }
        }
        .animation(Motion.fade, value: store.phase)
    }
}

/// The launch screen's whole coin, whose halves part as the app opens.
private struct LaunchCoin: View {
    @State private var gap = 0.0
    var body: some View { BrandCoin(gap: gap, size: 96).onAppear { withAnimation(Motion.coin) { gap = 1 } } }
}

/// What is open over the tabs.
enum Compose: Identifiable, Equatable {
    case expense(group: String?, person: String?, event: String? = nil), again(Expense), bill(Bill), edit(Expense), settle(group: String?, person: String?)
    var id: String {
        switch self {
        case .expense: "new"
        case .again(let e): "again-\(e.id)"
        case .bill(let b): "bill-\(b.id)"
        case .edit(let e): "edit-\(e.id)"
        case .settle(let g, let p): "settle-\(g ?? "")-\(p ?? "")"
        }
    }
    var isSettle: Bool { if case .settle = self { true } else { false } }
}
struct Settling: Hashable, Identifiable { var group: String?; var from: String; var to: String; var currency: String; var cents: Int; var id: String { "\(group ?? "")\(from)\(to)\(currency)" } }

@Observable final class Navigator {
    enum Tab: Hashable, CaseIterable { case home, groups, personal, activity, account }
    var tab = Tab.home
    var paths: [Tab: [Route]] = [:]
    var adding: Compose?
    var settling: Compose?
    var newGroup = false
    var joining = false
    /// The pages where the Add button has shrunk to its plus. It stays a plus there for as long as the page is open.
    private var shrunk: [Tab: Set<[Route]>] = [:]
    var mini: Bool { shrunk[tab]?.contains(paths[tab] ?? []) ?? false }
    func shrink() { if !mini { shrunk[tab, default: []].insert(paths[tab] ?? []) } }
    /// Pages that have closed open with the full button next time.
    func forget(_ t: Tab) { let p = paths[t] ?? []; shrunk[t] = shrunk[t]?.filter { p.starts(with: $0) } }
    /// Whether the page on screen has the Add button.
    var adds: Bool { top?.adds ?? (tab != .account) }
    /// What Add expense grows out of, and folds back into: the button, or the row it saved.
    var source: AnyHashable = "new"

    var top: Route.Place? { paths[tab]?.last?.place }
    /// The group on screen, so a new expense starts there.
    var openGroup: String? {
        for r in (paths[tab] ?? []).reversed() { if case .group(let id) = r.place { return id } }
        return nil
    }
    var openPerson: String? { if case .person(let id)? = top { id } else { nil } }
    /// The event on screen, so a new expense starts in it.
    var openEvent: String? { if case .event(let id, _)? = top { id } else { nil } }
    func path(_ t: Tab) -> Binding<[Route]> { Binding { self.paths[t] ?? [] } set: { self.paths[t] = $0 } }
    func push(_ place: Route.Place, from: String = "bar") { paths[tab, default: []].append(Route(place: place, from: from)) }

    func compose(_ c: Compose) {
        if c.isSettle { settling = c; return }
        source = "new-\(tab)"
        Haptics.bump()
        adding = c
    }
    /// What a tapped notification is about, with its group behind it. Anything half typed stays open on top.
    func open(_ l: PushLink, personal: String?, known: Bool) {
        switch l {
        case .inbox: tab = .home; paths[.home] = [Route(place: .notifications, from: "push")]
        case .insights: tab = .home; paths[.home] = [Route(place: .insights, from: "push")]
        case .group(let g), .expense(_, let g):
            tab = g == personal ? .personal : .groups
            var path = known && g != personal ? [Route(place: .group(g), from: "list")] : []
            if case .expense(let e, _) = l { path.append(Route(place: .expense(e), from: "push")) }
            paths[tab] = path
        }
    }
    /// The page an expense is listed on, opened if it isn't already.
    func show(_ e: Expense, personal: String?) {
        if e.groupId != nil, e.groupId == personal { tab = .personal; paths[.personal] = []; source = Route(place: .expense(e.id), from: "personal"); return }
        guard let g = e.groupId else { return }
        if let v = openEvent, v == e.eventId { source = Route(place: .expense(e.id), from: "event"); return }
        if openGroup != g || top != .group(g) {
            if openGroup == g, let i = paths[tab]?.lastIndex(where: { $0.place == .group(g) }) { paths[tab]?.removeSubrange((i + 1)...) }
            else { tab = .groups; paths[.groups] = [Route(place: .group(g), from: "list")] }
        }
        source = Route(place: .expense(e.id), from: "group")
    }
}

struct Main: View {
    @Environment(Store.self) private var store
    @State private var nav = Navigator()
    @AppStorage("invite") private var invite = ""
    @Environment(\.scenePhase) private var phase
    @Namespace private var zoom

    var body: some View {
        // The system's own bar: Liquid Glass from iOS 26, the standard bar before.
        TabView(selection: Binding { nav.tab } set: { t in
            // Tapping the tab you are on goes back to its start.
            if t == nav.tab { nav.paths[t] = [] } else { Haptics.tick() }
            nav.tab = t
        }) {
            Tab("Home", systemImage: "house.fill", value: .home) { Stack(tab: .home) { Home() } }
            Tab("Groups", systemImage: "person.2.fill", value: .groups) { Stack(tab: .groups) { Groups() } }
            Tab("Personal", systemImage: "wallet.bifold.fill", value: .personal) { Stack(tab: .personal) { Personal() } }
            Tab("Activity", systemImage: "clock.fill", value: .activity) { Stack(tab: .activity) { ActivityFeed() } }
            Tab("Account", systemImage: "person.crop.circle.fill", value: .account) { Stack(tab: .account) { Account() } }
        }
        .environment(nav)
        .environment(\.zoom, zoom)
        .sheet(item: $nav.adding) { c in
            Group {
                switch c {
                case .expense(let group, let person, let event): AddExpense(group: group, person: person, event: event)
                case .again(let e): AddExpense(again: e)
                case .bill(let b): AddExpense(bill: b)
                case .edit(let e): AddExpense(editing: e)
                case .settle: EmptyView()
                }
            }
            .environment(nav)
            .overlay { ToastView() }
            .presentationDetents([.large])
            .sheetCorners()
            .navigationTransition(.zoom(sourceID: nav.source, in: zoom))
        }
        .sheet(item: $nav.settling) { c in
            if case .settle(let group, let person) = c { SettleUp(group: group, person: person).environment(nav).sheetCorners() }
        }
        .sheet(isPresented: $nav.newGroup) { NewGroup().environment(nav).sheetCorners() }
        .sheet(isPresented: $nav.joining, onDismiss: { invite = "" }) { JoinGroup(start: invite).environment(nav).sheetCorners() }
        .task(id: invite) {
            guard !invite.isEmpty else { return }
            // One sheet at a time: whatever is open closes first.
            if nav.adding != nil || nav.settling != nil || nav.newGroup { nav.adding = nil; nav.settling = nil; nav.newGroup = false; try? await Task.sleep(for: .milliseconds(600)) }
            nav.joining = true
        }
        .task(id: phase) { if phase == .active, let d = SharedPhoto.take() { store.shared = d } }
        // A shared picture opens Add expense, which opens its scanner. A half-made group is finished first.
        .task(id: [store.shared != nil, nav.newGroup, nav.joining]) {
            guard store.shared != nil, nav.adding == nil, !nav.newGroup, !nav.joining else { return }
            if nav.settling != nil { nav.settling = nil; try? await Task.sleep(for: .milliseconds(600)) }
            guard !Task.isCancelled else { return }
            nav.compose(.expense(group: nav.openGroup, person: nav.openPerson, event: nav.openEvent))
        }
        .task(id: Push.shared.tapped) {
            guard let l = Push.shared.tapped else { return }
            // A group you were just added to isn't on this phone yet.
            if let g = l.group, store.group(g) == nil { await store.refresh() }
            guard !Task.isCancelled else { return }
            nav.open(l, personal: store.personal?.id, known: store.group(l.group) != nil)
            Push.shared.tapped = nil
        }
        .overlay { if nav.adding == nil, nav.settling == nil, !nav.newGroup, !nav.joining { ToastView() } }
    }
}

extension View {
    /// 38 pt corners before iOS 26, whose sheets follow the screen's own.
    @ViewBuilder func sheetCorners() -> some View {
        if #available(iOS 26, *) { self } else { presentationCornerRadius(38) }
    }
}

/// Add expense, above the bar's right end. It shrinks to its plus once you scroll down.
struct AddButton: View {
    @Environment(Navigator.self) private var nav
    var body: some View {
        Button { nav.compose(.expense(group: nav.openGroup ?? (nav.tab == .personal ? "personal" : nil), person: nav.openPerson, event: nav.openEvent)) } label: {
            HStack(spacing: 8) {
                Image(systemName: "plus").font(.body.weight(.bold))
                if !nav.mini { Text("Add expense").font(.body.weight(.semibold)).lineLimit(1).fixedSize().transition(.opacity) }
            }
            .foregroundStyle(Color.onAction)
            .frame(minWidth: 24, minHeight: 36)
        }
        .modifier(Prominent())
        .accessibilityLabel("Add expense")
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .animation(Motion.page, value: nav.mini)
    }
}
private struct Prominent: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26, *) { content.buttonStyle(.glassProminent).buttonBorderShape(.capsule).tint(.action) }
        else { content.buttonStyle(.borderedProminent).buttonBorderShape(.capsule).tint(.action).shadow(color: .black.opacity(0.18), radius: 12, y: 4) }
    }
}

struct Stack<Content: View>: View {
    @Environment(Navigator.self) private var nav
    @Environment(\.zoom) private var zoom
    var tab: Navigator.Tab
    @ViewBuilder var content: Content
    var body: some View {
        NavigationStack(path: nav.path(tab)) {
            content.environment(\.adds, tab != .account).navigationDestination(for: Route.self) { r in page(r).environment(\.adds, r.place.adds) }
        }
        .overlay(alignment: .bottomTrailing) {
            // It follows the tab on screen, not this one, so a tab without it is seen to lose it.
            if nav.adds {
                AddButton()
                    .modifier(ZoomSource(id: "new-\(tab)", zoom: zoom))
                    .padding(.trailing, 20).padding(.bottom, 12)
                    .transition(Motion.still ? .opacity : .scale(scale: 0.6, anchor: .bottomTrailing).combined(with: .opacity))
            }
        }
        // The keyboard covers the button instead of lifting it over what you are searching.
        .ignoresSafeArea(.keyboard, edges: .bottom)
        .animation(Motion.menu, value: nav.adds)
        .onChange(of: nav.paths[tab]) { nav.forget(tab) }
    }

    @ViewBuilder private func page(_ r: Route) -> some View {
        switch r.place {
        case .group(let id): GroupPage(id: id)
        case .expense(let id):
            if let zoom { ExpensePage(id: id).navigationTransition(.zoom(sourceID: AnyHashable(r), in: zoom)) } else { ExpensePage(id: id) }
        case .person(let id): PersonPage(id: id)
        case .balances(let id): BalancesPage(id: id)
        case .events(let g): EventsPage(group: g)
        case .event(let id, let g): EventPage(id: id, group: g)
        case .all: AllExpenses()
        case .insights: InsightsPage()
        case .notifications: NotificationsPage()
        case .search: SearchPage()
        case .profile: ProfilePage()
        case .upi: UpiPage()
        case .budgets: BudgetsPage()
        case .recurring: RecurringPage()
        case .bills: BillsPage()
        case .importing: ImportPage()
        case .look: AppearancePage()
        case .alerts: AlertsPage()
        case .connectors: ConnectorsPage()
        }
    }
}
