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
                .onOpenURL { u in
                    if PhoneCodes.took(u) { return }
                    switch Opened(u) {
                    case .invite(let code)?: invite = code
                    case .page(let link)?: Push.shared.tapped = link
                    case nil: break
                    }
                }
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
    case expense(group: String?, person: String?, event: String? = nil), again(Expense), bill(Bill), edit(Expense), unsent(Sending, server: Expense?), settle(group: String?, person: String?)
    var id: String {
        switch self {
        case .expense: "new"
        case .again(let e): "again-\(e.id)"
        case .bill(let b): "bill-\(b.id)"
        case .edit(let e): "edit-\(e.id)"
        case .unsent(let i, _): "unsent-\(i.id)"
        case .settle(let g, let p): "settle-\(g ?? "")-\(p ?? "")"
        }
    }
    var isSettle: Bool { if case .settle = self { true } else { false } }
}
struct Settling: Hashable, Identifiable { var group: String?; var from: String; var to: String; var currency: String; var cents: Int; var id: String { "\(group ?? "")\(from)\(to)\(currency)" } }

@Observable final class Navigator {
    /// `add` is the plus beside the tabs from iOS 27. It opens Add expense and is never the tab you are on.
    enum Tab: Hashable, CaseIterable { case home, groups, personal, activity, add }
    var tab = Tab.home
    var paths: [Tab: [Route]] = [:]
    var adding: Compose?
    var settling: Compose?
    var newGroup = false
    var joining = false
    /// Whether the page on screen has the Add button.
    var adds: Bool { top?.adds ?? true }
    /// Whether the plus sits in the tab bar, rather than above it.
    static var addsInBar: Bool { if #available(iOS 27, *) { true } else { false } }
    /// What Add expense grows out of, and folds back into: the button, or the row it saved.
    var source: AnyHashable = "new"
    /// The quick look at Insights, under Home.
    let peek = Peek()
    /// Home itself, with nothing opened on it or over it.
    var atHome: Bool { tab == .home && top == nil && adding == nil && settling == nil && !newGroup && !joining }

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
        source = Self.addsInBar ? "new" : "new-\(tab)"
        Haptics.bump()
        adding = c
    }
    /// The plus: a new expense, started where you are.
    func add() { compose(.expense(group: openGroup ?? (tab == .personal ? "personal" : nil), person: openPerson, event: openEvent)) }
    /// What a tapped notification is about, with its group behind it. Anything half typed stays open on top.
    func open(_ l: PushLink, personal: String?, known: Bool) {
        switch l {
        case .inbox: tab = .home; paths[.home] = [Route(place: .notifications, from: "push")]
        case .insights: tab = .home; paths[.home] = [Route(place: .insights(), from: "push")]
        case .person(let p): tab = .home; paths[.home] = [Route(place: .person(p), from: "push")]
        case .expense(let e, nil): tab = .home; paths[.home] = [Route(place: .expense(e), from: "push")]
        case .group(let g), .expense(_, let g?):
            tab = g == personal ? .personal : .groups
            var path = known && g != personal ? [Route(place: .group(g), from: "list")] : []
            if case .expense(let e, _) = l { path.append(Route(place: .expense(e), from: "push")) }
            paths[tab] = path
        }
    }
    /// The page an expense is listed on, opened if it isn't already: the one Add was opened from or over, or its group,
    /// Personal, the one other person on it, or All expenses when several share it without a group.
    func show(_ e: Expense, personal: String?, me: String) {
        func place(_ from: String) { source = Route(place: .expense(e.id), from: from) }
        let path = paths[tab] ?? []
        if let i = path.lastIndex(where: { lists($0.place, e) != nil }) { paths[tab] = Array(path[...i]); return place(lists(path[i].place, e)!) }
        if let g = e.groupId {
            if g == personal { tab = .personal; paths[.personal] = []; return place("personal") }
            tab = .groups; paths[.groups] = [Route(place: .group(g), from: "list")]; return place("group")
        }
        let others = e.others(than: me)
        // The first one of your own: Personal is made as it is saved.
        if others.isEmpty { tab = .personal; paths[.personal] = []; return place("personal") }
        tab = .home
        if others.count == 1 { paths[.home] = [Route(place: .person(others[0]), from: "push")]; place("person") } else { paths[.home] = [Route(place: .all, from: "push")]; place("all") }
    }
    private func lists(_ p: Route.Place, _ e: Expense) -> String? {
        switch p {
        case .group(let g): g == e.groupId ? "group" : nil
        case .event(let v, _): v == e.eventId ? "event" : nil
        case .person(let id): e.has(id) ? "person" : nil
        case .all: "all"
        default: nil
        }
    }
}

struct Main: View {
    @Environment(Store.self) private var store
    @State private var nav = Navigator()
    @AppStorage("invite") private var invite = ""
    @Environment(\.scenePhase) private var phase
    @Namespace private var zoom
    /// The plus in the bar, which widens into its place without it.
    @State private var shows = true

    var body: some View {
        SlidesAside(peek: nav.peek, enabled: nav.atHome) {
            // The system's own bar: Liquid Glass from iOS 26, the standard bar before.
            TabView(selection: Binding { nav.tab } set: { t in
                if t == .add { nav.add(); return }
                // Tapping the tab you are on goes back to its start.
                if t == nav.tab { nav.paths[t] = [] } else { Haptics.tick() }
                nav.tab = t
            }) {
                Tab("Home", systemImage: "house.fill", value: .home) { Stack(tab: .home) { Home() } }
                Tab("Groups", systemImage: "person.2.fill", value: .groups) { Stack(tab: .groups) { Groups() } }
                Tab("Personal", systemImage: "wallet.bifold.fill", value: .personal) { Stack(tab: .personal) { Personal() } }
                Tab("Activity", systemImage: "clock.fill", value: .activity) { Stack(tab: .activity) { ActivityFeed() } }
                if #available(iOS 27, *) {
                    Tab("Add expense", systemImage: "plus", value: Navigator.Tab.add, role: .prominent) { Color.page }.hidden(!shows)
                }
            }
            .onChange(of: nav.adds) {
                Task { @MainActor in TabBarMotion.run { shows = nav.adds } }
            }
            .overlay(alignment: .bottomTrailing) {
                // A tab can't be zoomed out of, so an unseen circle over the plus stands in for it.
                if Navigator.addsInBar {
                    Circle().fill(Color.page.opacity(0.02)).frame(width: 62, height: 62).modifier(ZoomSource(id: "new", zoom: zoom))
                        .padding(21).ignoresSafeArea().allowsHitTesting(false).accessibilityHidden(true)
                }
            }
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
                case .unsent(let i, let e): AddExpense(unsent: i, server: e)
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

/// The system lays its bar out in one step when a tab comes or goes. Changed inside a UIKit animation, the bar makes room smoothly.
@MainActor enum TabBarMotion {
    static func run(_ change: @escaping () -> Void) {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        guard let window, let bar = all(in: window).first(where: { $0 is UITabBar }) else { return change() }
        let before = Set(all(in: bar).map(ObjectIdentifier.init))
        UIView.animate(springDuration: Motion.still ? 0.15 : 0.4, bounce: Motion.still ? 0 : 0.15, options: [.allowUserInteraction, .beginFromCurrentState]) {
            change()
            window.layoutIfNeeded()
        }
        // What is new would fly in from the bar's corner: it appears in its own place instead.
        let new = all(in: bar).filter { !before.contains(ObjectIdentifier($0)) }
        new.forEach { $0.layer.removeAllAnimations() }
        for v in new where v.superview.map({ before.contains(ObjectIdentifier($0)) }) == true {
            let fade = CABasicAnimation(keyPath: "opacity"); fade.fromValue = 0; fade.duration = 0.2
            v.layer.add(fade, forKey: "appear")
            guard !Motion.still else { continue }
            let grow = CASpringAnimation(perceptualDuration: 0.34, bounce: 0.2); grow.keyPath = "transform.scale"; grow.fromValue = 0.6; grow.toValue = 1; grow.duration = grow.settlingDuration
            v.layer.add(grow, forKey: "grow")
        }
    }
    private static func all(in v: UIView) -> [UIView] { [v] + v.subviews.flatMap(all) }
}

extension View {
    /// 38 pt corners before iOS 26, whose sheets follow the screen's own.
    @ViewBuilder func sheetCorners() -> some View {
        if #available(iOS 26, *) { self } else { presentationCornerRadius(38) }
    }
}

/// Add expense before iOS 27, above the bar's right end: a plus in the system's own round button.
struct AddButton: View {
    @Environment(Navigator.self) private var nav
    var body: some View {
        Button { nav.add() } label: {
            Image(systemName: "plus").font(.title3.weight(.semibold)).foregroundStyle(Self.dark ? .white : Color.ink).frame(width: 22, height: 22)
        }
        .modifier(RoundGlass())
        .accessibilityLabel("Add expense")
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }
    private static var dark: Bool { if #available(iOS 26, *) { true } else { false } }
}
/// Dark glass, so the plus stands out on a white page.
private struct RoundGlass: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26, *) { content.buttonStyle(.glass(.regular.tint(Color(0x2A2B2F, 0x3A3B40)).interactive())).buttonBorderShape(.circle).controlSize(.large) }
        else { content.buttonStyle(.bordered).buttonBorderShape(.circle).controlSize(.large).background(.regularMaterial, in: .circle) }
    }
}

struct Stack<Content: View>: View {
    @Environment(Navigator.self) private var nav
    @Environment(\.zoom) private var zoom
    var tab: Navigator.Tab
    @ViewBuilder var content: Content
    var body: some View {
        NavigationStack(path: nav.path(tab)) {
            content.environment(\.adds, true).navigationDestination(for: Route.self) { r in page(r).environment(\.adds, r.place.adds) }
        }
        .overlay(alignment: .bottomTrailing) {
            // It follows the tab on screen, not this one, so a tab without it is seen to lose it.
            if nav.adds, !Navigator.addsInBar {
                AddButton()
                    .modifier(ZoomSource(id: "new-\(tab)", zoom: zoom))
                    .padding(.trailing, 20).padding(.bottom, 12)
                    .transition(Motion.still ? .opacity : .scale(scale: 0.6, anchor: .bottomTrailing).combined(with: .opacity))
            }
        }
        // The keyboard covers the button instead of lifting it over what you are searching.
        .ignoresSafeArea(.keyboard, edges: .bottom)
        .animation(Motion.menu, value: nav.adds)
    }

    @ViewBuilder private func page(_ r: Route) -> some View {
        switch r.place {
        case .group(let id): GroupPage(id: id)
        case .matching(let id): MatchingPage(group: id)
        case .expense(let id):
            if let zoom { ExpensePage(id: id).navigationTransition(.zoom(sourceID: AnyHashable(r), in: zoom)) } else { ExpensePage(id: id) }
        case .person(let id): PersonPage(id: id)
        case .balances(let id): BalancesPage(id: id)
        case .events(let g): EventsPage(group: g)
        case .event(let id, let g): EventPage(id: id, group: g)
        case .all: AllExpenses()
        case .account: Account()
        case .insights(let g, let c): InsightsPage(group: g, category: c)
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
