import SwiftUI

/// Where you stand, what you have spent, and who it is with.
struct Home: View {
    @Environment(\.dynamicTypeSize) private var size
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @State private var range = SpendRange.m1
    @State private var picked: Int?

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                Gate(home: true, empty: store.expenses.isEmpty && store.sharedGroups.isEmpty && store.people.isEmpty) {
                    standing.padding(.horizontal, 20)
                    spending
                    friends.padding(.horizontal, 20)
                }
            }
            .padding(.horizontal, store.loaded && !(store.expenses.isEmpty && store.sharedGroups.isEmpty) ? 0 : 20)
        }
        .mainPage()
        .toolbar {
            if #available(iOS 26, *) { ToolbarItem(placement: .topBarLeading) { brand }.sharedBackgroundVisibility(.hidden) }
            else { ToolbarItem(placement: .topBarLeading) { brand } }
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Insights", systemImage: "chart.pie") { nav.push(.insights()) }
                Button("Notifications", systemImage: store.unread > 0 ? "bell.badge" : "bell") { nav.push(.notifications) }
                    .accessibilityValue(store.unread > 0 ? "\(store.unread) unread" : "")
                Button("Search", systemImage: "magnifyingglass") { nav.push(.search) }
            }
            if #available(iOS 26, *) {
                ToolbarSpacer(.fixed, placement: .topBarTrailing)
                ToolbarItem(placement: .topBarTrailing) { account }
            } else { ToolbarItem(placement: .topBarTrailing) { account } }
        }
        .navigationBarTitleDisplayMode(.inline)
    }

    /// A real toolbar button, so the system draws its round glass and the pressed state.
    private var account: some View {
        Button { nav.push(.account) } label: { AccountFace(id: store.myId, name: store.me?.displayName ?? "", url: store.me?.avatarUrl) }
            .accessibilityLabel("Account and settings")
    }
    /// The name goes first when the row is short of room, and the coin stays.
    private var brand: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { BrandCoin(size: 26); Text("SplitEco").font(.headline).foregroundStyle(Color.ink).fixedSize() }
            BrandCoin(size: 26)
        }
        .accessibilityElement(children: .ignore).accessibilityLabel("SplitEco").accessibilityAddTraits(.isHeader)
    }

    // MARK: Where you stand

    private var standing: some View {
        let all = store.balances?.overallBalances.filter { $0.amountCents != 0 } ?? []
        let lead = all.lead, cents = lead?.amountCents ?? 0
        return VStack(alignment: .leading, spacing: 4) {
            Text(cents == 0 ? "Balance" : cents > 0 ? "You're owed" : "You owe").font(.subheadline).foregroundStyle(Color.muted)
            Text(cents == 0 ? "All square" : cents.moneyExact(lead!.currency))
                .font(.system(size: 42, weight: .bold)).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1)
                .foregroundStyle(cents == 0 ? Color.ink : .money(cents))
                .contentTransition(.numericText(value: Double(cents))).animation(Motion.roll, value: cents)
            ForEach(all.filter { $0.currency != lead?.currency }, id: \.currency) { m in
                Text("\(m.amountCents > 0 ? "You're also owed" : "You also owe") \(m.amountCents.moneyExact(m.currency))").font(.subheadline).foregroundStyle(Color.money(m.amountCents))
            }
            Text(line).font(.subheadline).foregroundStyle(Color.muted)
        }
        .padding(.top, 10)
        .accessibilityElement(children: .combine)
        .accessibilityAction(named: "Quick look at Insights") { nav.peek.settle(true) }
    }
    private var line: String {
        let nets = store.people.compactMap { $0.netBalances?.lead?.amountCents }.filter { $0 != 0 }
        let up = nets.filter { $0 > 0 }.count, down = nets.count - up
        let a = up == 0 ? nil : "\(up) \(up == 1 ? "person owes" : "people owe") you"
        let b = down == 0 ? nil : "you owe \(down) \(down == 1 ? "person" : "people")"
        guard a != nil || b != nil else { return "You're settled up with everyone." }
        let s = [a, b].compactMap { $0 }.joined(separator: " · ")
        return s.prefix(1).uppercased() + s.dropFirst()
    }

    // MARK: What you spent

    @ViewBuilder private var spending: some View {
        let currency = store.balances?.overallBalances.lead?.currency ?? Currency.preferred
        let points = spendSeries(spendRows(store.counted, me: store.myId, currency: currency), range: range)
        let i = picked.map { min($0, points.count - 1) } ?? points.count - 1, now = points[i]
        VStack(alignment: .leading, spacing: 2) {
            Text(range == .m1 ? (picked == nil ? "Your share, last 30 days" : "Your share, \(points[0].label) to \(now.label)") : "Your share in \(now.label)")
                .font(.subheadline).foregroundStyle(Color.muted)
            Text(now.cents.moneyWhole(currency)).font(.title2.weight(.semibold)).monospacedDigit().foregroundStyle(Color.ink)
                .contentTransition(.numericText(value: Double(now.cents))).animation(picked == nil ? Motion.roll : Motion.snap, value: now.cents)
        }
        .padding(.horizontal, 20).padding(.top, 22)
        SpendGraph(points: points, smooth: range != .m1, picked: $picked).frame(height: 132).padding(.top, 8)
        Picker("Range", selection: $range) { ForEach(SpendRange.allCases) { Text($0.rawValue).tag($0) } }
            .pickerStyle(.segmented).padding(.horizontal, 20).padding(.top, 12)
            .onChange(of: range) { Haptics.tick(); picked = nil }
        // Over the whole range: 1M's last point already is, months are added up.
        let count = range == .m1 ? points.last!.count : points.reduce(0) { $0 + $1.count }
        let total = range == .m1 ? points.last!.cents : points.reduce(0) { $0 + $1.cents }
        // Side by side until the text is too big for three columns.
        (size.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 12)) : AnyLayout(HStackLayout(spacing: 0))) {
            figure("\(count)", count == 1 ? "expense" : "expenses")
            figure(count == 0 ? "–" : (total / count).moneyWhole(currency), "avg share")
            figure(top(points)?.label ?? "–", "top spend")
        }
        .padding(.vertical, 14).background(Color.card, in: .rect(cornerRadius: 22, style: .continuous))
        .padding(.horizontal, 20).padding(.top, 16)
    }
    private func top(_ p: [SpendPoint]) -> Category? {
        if range == .m1 { return p.last?.top }
        let currency = store.balances?.overallBalances.lead?.currency ?? Currency.preferred
        let start = Calendar.current.date(byAdding: .month, value: 1 - p.count, to: .now)!
        let from = String(Day.iso(start).prefix(7))
        let by = Dictionary(grouping: spendRows(store.counted, me: store.myId, currency: currency).filter { $0.day >= from }, by: \.category).mapValues { $0.reduce(0) { $0 + $1.cents } }
        return by.max { ($0.value, $1.key.rawValue) < ($1.value, $0.key.rawValue) }?.key
    }
    private func figure(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) { Text(value).font(.body.weight(.semibold)).monospacedDigit().foregroundStyle(Color.ink); Text(label).font(.footnote).foregroundStyle(Color.muted) }
            .lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity).accessibilityElement(children: .combine)
    }

    // MARK: Friends

    @ViewBuilder private var friends: some View {
        if !store.people.isEmpty {
            ListHeading("Friends").padding(.top, 26).padding(.bottom, 4)
            ForEach(store.people) { f in
                RouteLink(place: .person(f.userId), from: "home") {
                    HStack(spacing: 12) {
                        Avatar(id: f.userId, name: f.displayName, url: f.avatarUrl, size: 42)
                        Ends { Text(f.displayName).foregroundStyle(Color.ink) } tail: { Owing(money: f.netBalances?.lead) }
                    }
                    .padding(.vertical, 9).accessibilityElement(children: .combine)
                }
            }
        }
    }
}

/// Your picture or initials with a gear on it: this is you, and where things are set.
struct AccountFace: View {
    var id: String
    var name: String
    var url: String?
    var body: some View {
        Avatar(id: id, name: name, url: url, size: 34)
            .overlay(alignment: .bottomTrailing) {
                Image(systemName: "gearshape.fill").font(.system(size: 11, weight: .semibold)).foregroundStyle(Color.onAction)
                    .frame(width: 17, height: 17).background(Color.action, in: .circle)
                    .padding(2).background(Color.page, in: .circle)
                    .offset(x: 6, y: 5)
            }
            .frame(width: 34, height: 34)
            // Bars don't grow with the text; the system shows a big label on a long press instead.
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .accessibilityHidden(true)
    }
}

/// Your spending, edge to edge. Run a finger along it to read any point.
struct SpendGraph: View {
    var points: [SpendPoint]
    var smooth: Bool
    @Binding var picked: Int?

    var body: some View {
        GeometryReader { g in
            let ys = heights(g.size), i = min(picked ?? points.count - 1, points.count - 1), x = x(i, g.size)
            ZStack {
                SpendLine(ys: ys, smooth: smooth, close: true).fill(Color.ink.opacity(0.07))
                SpendLine(ys: ys, smooth: smooth, close: false).stroke(Color.ink, style: .init(lineWidth: 2.6, lineCap: .round, lineJoin: .round))
                Path { $0.move(to: .init(x: x, y: ys[i])); $0.addLine(to: .init(x: x, y: g.size.height)) }.stroke(Color.strong, style: .init(lineWidth: 1.5, dash: [3, 4]))
                Circle().fill(Color.ink).stroke(Color.page, lineWidth: 3).frame(width: 14, height: 14).position(x: x, y: ys[i])
            }
            .contentShape(.rect)
            // From the very edge the pull is Home's own, for the quick look.
            .gesture(HoldToScrub(edge: 24) { p in
                guard let p else { return }
                let n = max(0, min(points.count - 1, Int(((p.x - 14) / max(g.size.width - 28, 1) * CGFloat(points.count - 1)).rounded())))
                if n != i { Haptics.tick(); picked = n == points.count - 1 ? nil : n }
            })
        }
        .accessibilityElement()
        .accessibilityLabel("Your share over time")
        .accessibilityValue({ let p = points[min(picked ?? points.count - 1, points.count - 1)]; return "\(p.label), \(p.cents.moneyWhole(Currency.preferred))" }())
        .accessibilityAdjustableAction { d in
            let i = (picked ?? points.count - 1) + (d == .increment ? 1 : -1)
            guard points.indices.contains(i) else { return }
            Haptics.tick(); picked = i == points.count - 1 ? nil : i
        }
    }
    private func heights(_ s: CGSize) -> [CGFloat] {
        let top = Double(max(points.map(\.cents).max() ?? 0, 1)) * 1.12
        return points.map { 8 + (s.height - 12) * CGFloat(1 - Double($0.cents) / top) }
    }
    private func x(_ i: Int, _ s: CGSize) -> CGFloat { 14 + CGFloat(i) / CGFloat(max(points.count - 1, 1)) * (s.width - 28) }
}
nonisolated private struct SpendLine: Shape {
    var ys: [CGFloat]
    var smooth: Bool
    var close: Bool
    func path(in r: CGRect) -> Path {
        guard ys.count > 1 else { return Path() }
        let w = (r.width - 28) / CGFloat(ys.count - 1)
        var p = Path()
        p.move(to: .init(x: 14, y: ys[0]))
        for i in 1..<ys.count {
            let a = 14 + CGFloat(i - 1) * w, b = 14 + CGFloat(i) * w
            if smooth { p.addCurve(to: .init(x: b, y: ys[i]), control1: .init(x: (a + b) / 2, y: ys[i - 1]), control2: .init(x: (a + b) / 2, y: ys[i])) }
            else { p.addLine(to: .init(x: b, y: ys[i])) }
        }
        if close { p.addLine(to: .init(x: r.width - 14, y: r.height)); p.addLine(to: .init(x: 14, y: r.height)); p.closeSubpath() }
        return p
    }
}

/// Sideways drags scrub; up and down still scrolls the page.
struct HoldToScrub: UIGestureRecognizerRepresentable {
    /// How much of the screen's left edge it leaves alone.
    var edge: CGFloat = 0
    var moved: (CGPoint?) -> Void
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        let edge: CGFloat
        init(edge: CGFloat) { self.edge = edge }
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard let p = g as? UIPanGestureRecognizer else { return true }
            let v = p.velocity(in: p.view), from = p.location(in: nil).x - p.translation(in: nil).x
            return abs(v.x) > abs(v.y) && from >= edge
        }
        /// What moves the whole page waits until this has let the finger go by. Scrolling doesn't.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool { other is UIPanGestureRecognizer && !(other.view is UIScrollView) }
    }
    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator(edge: edge) }
    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let p = UIPanGestureRecognizer()
        p.maximumNumberOfTouches = 1
        p.delegate = context.coordinator
        return p
    }
    func handleUIGestureRecognizerAction(_ r: UIPanGestureRecognizer, context: Context) {
        switch r.state {
        case .began, .changed: moved(context.converter.localLocation)
        default: moved(nil)
        }
    }
}
