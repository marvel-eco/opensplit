import Charts
import SwiftUI

// MARK: The quick look

/// How far Home has slid aside, up to `width`: all of the screen but a strip of Home.
@Observable final class Peek {
    fileprivate(set) var x: CGFloat = 0
    private(set) var open = false
    /// From the first point of a pull until Home is back in place.
    private(set) var showing = false
    fileprivate(set) var width: CGFloat = 338
    /// Where the card is on screen, also half way through a spring, so a finger can catch it.
    @ObservationIgnored fileprivate var live: CGFloat = 0
    @ObservationIgnored private var caught: CGFloat = 0
    @ObservationIgnored private var turn = 0

    fileprivate func grab() { caught = min(width, max(0, live)); turn += 1; showing = true; put(caught) }
    fileprivate func drag(_ by: CGFloat) { put(min(width, max(0, caught + by))) }
    private func put(_ to: CGFloat) { var t = Transaction(); t.disablesAnimations = true; withTransaction(t) { x = to } }
    func settle(_ to: Bool, speed: CGFloat = 0) {
        let end = to ? width : 0, left = end - live
        turn += 1; let mine = turn
        showing = true
        withAnimation(Motion.aside(open: to, speed: abs(left) > 1 ? speed / left : 0), completionCriteria: .removed) { open = to; x = end } completion: { if mine == self.turn, !to { self.showing = false } }
    }
    fileprivate func fit(_ w: CGFloat) { guard w > 0, w != width else { return }; width = w; if open { put(w) } }
}
extension Motion {
    /// The spring takes over the finger's speed, given as a share of the way still to go each second.
    fileprivate static func aside(open: Bool, speed: Double) -> Animation {
        if still { return .linear(duration: 0.3) }
        let w = 2 * Double.pi / (open ? 0.5 : 0.42)
        return .interpolatingSpring(mass: 1, stiffness: w * w, damping: 2 * (open ? 0.86 : 1) * w, initialVelocity: speed)
    }
}

/// Home, its bar and the plus move as one card, with the quick look underneath. The graph and the range control keep their own sideways moves.
struct SlidesAside<Card: View>: View {
    private nonisolated struct Room: Equatable { var width: CGFloat; var insets: EdgeInsets }
    var peek: Peek
    var enabled: Bool
    @ViewBuilder var card: Card
    @State private var insets = EdgeInsets()

    var body: some View {
        ZStack(alignment: .topLeading) {
            if peek.showing {
                QuickLook(peek: peek).frame(width: peek.width).accessibilityHidden(!peek.open)
                    .modifier(Under(x: peek.x, width: peek.width))
            }
            card.accessibilityHidden(peek.open).modifier(Aside(x: peek.x, peek: peek, insets: insets))
        }
        .background(Color.page.ignoresSafeArea())
        .onGeometryChange(for: Room.self) { Room(width: $0.size.width, insets: $0.safeAreaInsets) } action: { r in insets = r.insets; peek.fit(r.width - 52) }
        .gesture(PullAside(peek: peek, enabled: enabled))
        .onChange(of: enabled) { if !enabled, peek.showing { peek.settle(false) } }
        .accessibilityAction(.escape) { if peek.open { peek.settle(false) } }
    }
}
private struct Under: ViewModifier, Animatable {
    var x: CGFloat
    var width: CGFloat
    var animatableData: CGFloat { get { x } set { x = newValue } }
    func body(content: Content) -> some View {
        let t = Motion.still ? 1 : min(1, max(0, x / width))
        content.scaleEffect(0.93 + 0.07 * t).offset(x: -46 * (1 - t)).opacity(0.25 + 0.75 * t)
    }
}
private struct Aside: ViewModifier, Animatable {
    var x: CGFloat
    var peek: Peek
    var insets: EdgeInsets
    var animatableData: CGFloat { get { x } set { x = newValue } }

    func body(content: Content) -> some View {
        let _ = peek.live = x
        let t = min(1, max(0, x / peek.width)), still = Motion.still
        let shape = CardShape(radius: 46 * t, insets: insets)
        content
            .overlay {
                // The strip of Home that stays in sight is one button.
                if peek.showing {
                    Button { peek.settle(false) } label: { Color.black.opacity(0.08 * t).ignoresSafeArea().contentShape(.rect) }
                        .buttonStyle(.plain).allowsHitTesting(peek.open).accessibilityHidden(!peek.open).accessibilityLabel("Back to Home")
                }
            }
            .clipShape(shape)
            .background { if peek.showing { shape.fill(Color.page).shadow(color: .black.opacity(0.18 * t), radius: 22, x: -6) } }
            // With Reduce Motion nothing slides: it fades over to where it goes.
            .opacity(still ? abs(2 * t - 1) : 1)
            .offset(x: still ? (t > 0.5 ? peek.width : 0) : max(0, x))
    }
}
/// The whole screen, safe areas included, with round corners. At rest it is far bigger, so nothing is cut.
private nonisolated struct CardShape: Shape {
    var radius: CGFloat
    var insets: EdgeInsets
    func path(in r: CGRect) -> Path {
        guard radius > 0 else { return Path(r.insetBy(dx: -400, dy: -400)) }
        let all = CGRect(x: r.minX - insets.leading, y: r.minY - insets.top, width: r.width + insets.leading + insets.trailing, height: r.height + insets.top + insets.bottom)
        return Path(roundedRect: all, cornerRadius: radius, style: .continuous)
    }
}
private struct PullAside: UIGestureRecognizerRepresentable {
    var peek: Peek
    var enabled: Bool
    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var peek: Peek
        var enabled = false
        init(peek: Peek) { self.peek = peek }
        func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard let p = g as? UIPanGestureRecognizer else { return false }
            let v = p.velocity(in: nil)
            return abs(v.x) > abs(v.y) && (peek.showing || enabled && v.x > 0)
        }
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
            var v = touch.view
            while let on = v { if on is UISegmentedControl || on is UITabBar { return false }; v = on.superview }
            return true
        }
    }
    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator(peek: peek) }
    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let p = UIPanGestureRecognizer()
        p.maximumNumberOfTouches = 1
        p.delegate = context.coordinator
        context.coordinator.enabled = enabled
        return p
    }
    func updateUIGestureRecognizer(_ p: UIPanGestureRecognizer, context: Context) { context.coordinator.enabled = enabled }
    func handleUIGestureRecognizerAction(_ p: UIPanGestureRecognizer, context: Context) {
        let speed = p.velocity(in: nil).x
        switch p.state {
        case .began: peek.grab(); peek.drag(p.translation(in: nil).x)
        case .changed: peek.drag(p.translation(in: nil).x)
        case .ended: peek.settle(opensAfter(peek.x, width: peek.width, speed: speed), speed: speed)
        case .cancelled, .failed: peek.settle(peek.x > peek.width / 2)
        default: break
        }
    }
}

extension Store {
    fileprivate var mainCurrency: String { balances?.overallBalances.lead?.currency ?? Currency.preferred }
    /// The oldest day on this phone, when its list was cut short.
    fileprivate var loadedFrom: String? { expenses.count < 100 ? nil : expenses.map { String($0.expenseDate.prefix(10)) }.min() }
    /// Whether anything was spent in Personal, which is when leaving it out makes sense.
    fileprivate var spentAlone: Bool { counted.contains { $0.isPersonal(myId, personal?.id) } }
}

/// Five seconds of figures: the last 30 days, your share, your main currency.
private struct QuickLook: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @AccessibilityFocusState private var titled: Bool
    var peek: Peek

    var body: some View {
        let currency = store.mainCurrency
        let f = figures(store.counted, me: store.myId, SpendQuestion(range: .m1, currency: currency), personal: store.personal?.id, loadedFrom: store.loadedFrom)
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text("The last 30 days").font(.title2.bold()).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader).accessibilityFocused($titled)
                Text("Your share").font(.subheadline).foregroundStyle(Color.muted).padding(.top, 22)
                Total(cents: f.total, currency: currency)
                if let b = f.before { Compared(total: f.total, before: b, range: .m1, currency: currency) }
                if f.count == 0 { Text("Nothing spent in the last 30 days.").foregroundStyle(Color.muted).padding(.top, 28) }
                else {
                    bar(f).padding(.top, 22).padding(.bottom, 10)
                    ForEach(f.categories.prefix(3), id: \.key) { t in
                        Button { full(t.key) } label: {
                            HStack(spacing: 10) {
                                Circle().fill(t.key.color).frame(width: 10, height: 10)
                                Ends { Text(t.key.label).foregroundStyle(Color.ink) } tail: { Text(t.cents.moneyShort(currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink) }
                            }
                            .frame(minHeight: 48).contentShape(.rect).accessibilityElement(children: .combine)
                        }
                        .buttonStyle(.row)
                    }
                    let more = f.categories.dropFirst(3)
                    if !more.isEmpty { Text("\(more.count) more \(more.count == 1 ? "category" : "categories"), \(more.reduce(0) { $0 + $1.cents }.moneyShort(currency))").font(.subheadline).foregroundStyle(Color.muted).padding(.vertical, 6) }
                    if let r = f.rows.first {
                        Text("Biggest expense").font(.subheadline).foregroundStyle(Color.muted).padding(.top, 20)
                        Button { nav.push(.expense(r.id), from: "quick") } label: {
                            HStack(spacing: 12) {
                                CategoryDisc(category: r.e.category, size: 38)
                                Ends { Text(r.e.description).foregroundStyle(Color.ink) } tail: { Text(r.cents.moneyShort(currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink) }
                            }
                            .frame(minHeight: 56).contentShape(.rect).accessibilityElement(children: .combine)
                        }
                        .buttonStyle(.row)
                    }
                    Button("See full insights") { full() }.buttonStyle(.main).padding(.top, 24)
                }
            }
            .padding(20)
        }
        .scrollIndicators(.hidden)
        .onChange(of: peek.open) { if peek.open { titled = true } }
    }
    /// Opening a page on Home also brings Home back.
    private func full(_ c: Category? = nil) { nav.push(.insights(category: c), from: "quick") }
    private func bar(_ f: Figures) -> some View {
        GeometryReader { g in
            let room = g.size.width - 2 * CGFloat(f.categories.count - 1)
            HStack(spacing: 2) { ForEach(f.categories, id: \.key) { t in t.key.color.frame(width: max(2, room * CGFloat(t.cents) / CGFloat(max(1, f.total)))) } }
        }
        .frame(height: 12).clipShape(.capsule).accessibilityHidden(true)
    }
}

private struct Total: View {
    var cents: Int
    var currency: String
    var body: some View {
        Text(cents.moneyExact(currency)).font(.system(size: 42, weight: .bold)).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1).foregroundStyle(Color.ink)
            .contentTransition(.numericText(value: Double(cents))).animation(Motion.roll, value: cents)
    }
}
/// "₹3,548 more than the 30 days before". The words carry the direction, and the arrow repeats it.
private struct Compared: View {
    var total: Int
    var before: SpentBefore
    var range: SpendRange
    var currency: String
    var body: some View {
        let by = total - before.cents, words = range.beforeWords(before)
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: by > 0 ? "arrow.up.right" : by < 0 ? "arrow.down.right" : "equal").fontWeight(.semibold).accessibilityHidden(true)
            Text(by == 0 ? "The same as \(words)" : "\(by.moneyShort(currency)) \(by > 0 ? "more" : "less") than \(words)").fixedSize(horizontal: false, vertical: true)
        }
        .font(.subheadline).foregroundStyle(Color.ink).padding(.top, 4)
    }
}

// MARK: The full view

private func times(_ n: Int) -> String { "\(n) \(n == 1 ? "expense" : "expenses")" }
/// The most expenses one list asks for.
private let listed = 100

struct InsightsPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @State private var range = SpendRange.m1
    @State private var by: SpendFilters
    @State private var personal = true
    @State private var picked: String?
    @State private var filtering = false
    /// The server's figures for each question asked so far. Without them the phone's own sums stand in.
    @State private var answers: [SpendQuestion: Insights] = [:]
    @State private var last: Insights?
    @State private var refused: Set<SpendQuestion> = []
    @State private var column: String?
    @State private var showsColumn = false
    @State private var every: Set<String> = []
    @State private var angle: Int?
    private nonisolated struct R: Decodable, Sendable { var insights: Insights }

    init(group: String? = nil, category: Category? = nil) { _by = State(initialValue: SpendFilters(group: group, category: category)) }

    private var money: [String] { if let c = last?.currencies, !c.isEmpty { c } else { currencies(store.counted, me: store.myId, whole: by.whole) } }
    private var currency: String {
        let all = money
        if let picked, all.contains(picked) { return picked }
        return all.isEmpty || all.contains(store.mainCurrency) ? store.mainCurrency : all[0]
    }
    private var question: SpendQuestion { SpendQuestion(range: range, currency: currency, personal: personal, by: by) }
    private struct Asked: Hashable { var q: SpendQuestion; var at: Date? }

    var body: some View {
        let q = question, currency = q.currency
        let phone = figures(store.counted, me: store.myId, q, personal: store.personal?.id, loadedFrom: store.loadedFrom)
        let served = answers[q]?.figures(q), f = served ?? phone, asking = served == nil && !refused.contains(q)
        let short = served == nil && store.loadedFrom.map { (f.span.start ?? "") < $0 } ?? false
        let hasPersonal = store.spentAlone || last?.hasPersonal == true
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                Picker("Range", selection: $range) { ForEach(SpendRange.allCases) { Text($0.rawValue).tag($0) } }.pickerStyle(.segmented).padding(.top, 8).padding(.bottom, 4)
                chips(hasPersonal)
                if asking, f.allCount == 0 { ProgressView().frame(maxWidth: .infinity, minHeight: 236) }
                else if f.allCount == 0, !by.any { EmptyNote(title: "Nothing to add up yet", note: "Add an expense and this page shows where your money goes.") }
                else {
                    head(f, q, asking: asking, short: short).opacity(asking && short ? 0.5 : 1)
                    if f.count == 0 {
                        VStack(spacing: 8) {
                            Text(by.any ? "No expenses match these filters." : "Nothing spent here. Try a longer range.").foregroundStyle(Color.muted).multilineTextAlignment(.center)
                            if by.any { Button("Clear filters") { narrow(SpendFilters()) }.buttonStyle(.quiet) }
                        }
                        .frame(maxWidth: .infinity).padding(.vertical, 28)
                    } else { time(f, q, served: served != nil, phone: phone) }
                    if !f.categories.isEmpty { categories(f, currency) }
                    if f.count > 0 {
                        if by.group == nil, f.groups.count > 1 { groups(f, currency) }
                        if by.person == nil, !f.people.isEmpty { people(f, currency) }
                        heading("Largest expenses")
                        Spent(q: q, days: f.span, served: served != nil, phone: phone.rows, most: every.contains("largest") ? nil : 5, from: "largest")
                        if !every.contains("largest"), f.count > 5 { all("largest", f.count > listed ? "See the largest \(listed)" : "See all \(f.count) expenses") }
                    }
                }
            }
            .padding(.horizontal, 20)
        }
        .mainPage(pulls: false)
        .navigationTitle("Insights").navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $filtering) {
            FilterSheet(by: by, set: narrow, figures: f, ready: !(asking && short), money: money, currency: currency, setCurrency: { Haptics.tick(); picked = $0 }, personal: hasPersonal ? $personal : nil).sheetCorners()
        }
        .onChange(of: range) { Haptics.tick() }
        .onChange(of: q) { column = nil; showsColumn = false; every = []; angle = nil }
        .task(id: Asked(q: q, at: store.savedAt)) {
            do {
                let r: R = try await store.api.get("/splits/insights", q.params)
                withAnimation(Motion.page) { if r.insights.figures(q) == nil { refused.insert(q) } else { answers[q] = r.insights; last = r.insights; refused.remove(q) } }
            } catch { if !Task.isCancelled { refused.insert(q) } }
        }
    }

    private func narrow(_ to: SpendFilters) { Haptics.tick(); withAnimation(Motion.menu) { by = to } }
    private func heading(_ t: String) -> some View { ListHeading(t).padding(.top, 26).padding(.bottom, 6) }
    private func all(_ id: String, _ label: String) -> some View { Button(label) { withAnimation(Motion.page) { _ = every.insert(id) } }.fontWeight(.semibold).foregroundStyle(Color.ink).frame(minHeight: 44) }
    /// Nil for a group that isn't on this phone.
    private func name(_ group: String?) -> String? { group == nil ? "No group" : group == store.personal?.id || group!.hasPrefix("grp_personal_") ? "Personal" : store.group(group)?.name }

    private func chips(_ hasPersonal: Bool) -> some View {
        var set: [(String, () -> Void)] = []
        if let g = by.group { set.append((name(g) ?? "One group", { var b = by; b.group = nil; narrow(b) })) }
        if let p = by.person { set.append((store.name(p), { var b = by; b.person = nil; narrow(b) })) }
        if let c = by.category { set.append((c.label, { var b = by; b.category = nil; narrow(b) })) }
        if by.whole { set.append(("Whole bills", { var b = by; b.whole = false; narrow(b) })) }
        if !personal, hasPersonal, by.group == nil { set.append(("Without Personal", { Haptics.tick(); personal = true })) }
        return Wrap(gap: 8) {
            Button { filtering = true } label: { Label("Filters", systemImage: "slider.horizontal.3") }.buttonStyle(ChipStyle())
            ForEach(set, id: \.0) { label, clear in
                Button(action: clear) { HStack(spacing: 6) { Text(label); Image(systemName: "xmark").font(.caption2.weight(.bold)) } }.buttonStyle(ChipStyle(on: true)).accessibilityLabel(label).accessibilityHint("Clears this filter")
            }
            if set.isEmpty { Text("Nothing filtered").font(.subheadline).foregroundStyle(Color.muted).frame(minHeight: 44).padding(.leading, 4) }
        }
    }

    private func head(_ f: Figures, _ q: SpendQuestion, asking: Bool, short: Bool) -> some View {
        let words = switch range { case .m1: "the last 30 days"; case .m3: "the last 3 months"; case .m6: "the last 6 months"; case .y1: "the last 12 months"; case .all: "all time" }
        let what = [by.whole ? "Whole bills" : "Your share", by.category.map { "on \($0.label)" }, by.group.map { "in \(name($0) ?? "this group")" }, by.person.map { "with \(store.name($0))" }].compactMap { $0 }.joined(separator: " ")
        return VStack(alignment: .leading, spacing: 0) {
            Text("\(what), \(words)").font(.subheadline).foregroundStyle(Color.muted)
            Total(cents: f.total, currency: q.currency)
            if let b = f.before { Compared(total: f.total, before: b, range: range, currency: q.currency) }
            if f.count > 0 { Text("\(times(f.count)) · \(f.perDay().moneyShort(q.currency)) a day").font(.subheadline).foregroundStyle(Color.muted).padding(.top, 4) }
            if !asking, short, let from = store.loadedFrom {
                Text("Adds up the newest 100 expenses on this phone, back to \(Day.label(Day.date(from))). The rest needs a connection.").font(.subheadline).foregroundStyle(Color.muted).padding(.top, 8)
            }
        }
        .padding(.top, 12)
    }

    @ViewBuilder private func time(_ f: Figures, _ q: SpendQuestion, served: Bool, phone: Figures) -> some View {
        let columns = spendColumns(f, week: range.byWeek), on = columns.first { $0.from == column }
        let average = columns.isEmpty ? 0 : columns.reduce(0) { $0 + $1.cents } / columns.count
        heading(range.byWeek ? "By week" : "By month")
        Text(on.map { "\($0.title(range.byWeek)) · \($0.cents.moneyShort(q.currency))" } ?? "\(average.moneyShort(q.currency)) on average").fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink)
        Columns(all: columns, on: on, week: range.byWeek, currency: q.currency) { c in
            guard c?.from != column else { return }
            if c != nil { Haptics.tick() } else { showsColumn = false }
            column = c?.from
        }
        if let on, on.count > 0 {
            Button(showsColumn ? "Hide them" : on.count == 1 ? "See this expense" : "See these \(on.count) expenses") { withAnimation(Motion.page) { showsColumn.toggle() } }.fontWeight(.semibold).foregroundStyle(Color.ink).frame(minHeight: 44)
            if showsColumn { let days = DaySpan(start: on.from, end: on.to); Spent(q: q, days: days, served: served, phone: phone.rows, most: nil, from: "column").id(on.from) }
        }
    }

    @ViewBuilder private func categories(_ f: Figures, _ currency: String) -> some View {
        let on = f.categories.first { $0.key == by.category }, whole = f.categories.reduce(0) { $0 + $1.cents }
        heading("By category")
        ZStack {
            Chart(f.categories, id: \.key) { t in
                SectorMark(angle: .value(t.key.label, t.cents), innerRadius: .fixed(by.category == t.key ? 80 : 84), outerRadius: .fixed(by.category == t.key ? 114 : 110), angularInset: f.categories.count > 1 ? 1.5 : 0)
                    .foregroundStyle(t.key.color).opacity(by.category == nil || by.category == t.key ? 1 : 0.35)
            }
            .chartLegend(.hidden).chartAngleSelection(value: $angle).accessibilityHidden(true)
            VStack(spacing: 2) {
                Text(on?.key.label ?? "Total").font(.subheadline).foregroundStyle(Color.muted)
                Text((on?.cents ?? f.total).moneyWhole(currency)).font(.title.bold()).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1).foregroundStyle(Color.ink).contentTransition(.numericText())
            }
            .frame(maxWidth: 150).allowsHitTesting(false)
        }
        .frame(width: 236, height: 236).frame(maxWidth: .infinity).padding(.vertical, 8)
        .onChange(of: angle) {
            guard let angle else { return }
            var run = 0
            if let t = f.categories.first(where: { run += $0.cents; return angle <= run }) { choose(t.key) }
        }
        let shown = every.contains("categories") ? f.categories : first(f.categories, 4) { $0.key == by.category }
        ForEach(shown, id: \.key) { t in
            Button { choose(t.key) } label: {
                HStack(spacing: 12) {
                    CategoryDisc(category: t.key, size: 38)
                    Ends { VStack(alignment: .leading, spacing: 1) { Text(t.key.label).fontWeight(by.category == t.key ? .semibold : .regular).foregroundStyle(Color.ink); Text(percent(t.cents, of: whole)).font(.footnote).foregroundStyle(Color.muted) } }
                        tail: { Text(t.cents.moneyShort(currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink) }
                }
                .padding(.vertical, 9).contentShape(.rect).accessibilityElement(children: .combine)
            }
            .buttonStyle(.row).accessibilityAddTraits(by.category == t.key ? .isSelected : [])
        }
        if shown.count < f.categories.count { all("categories", "See all \(f.categories.count) categories") }
    }
    private func choose(_ c: Category) { var b = by; b.category = b.category == c ? nil : c; narrow(b) }
    /// The first few, always with the chosen one among them.
    private func first<T>(_ l: [T], _ n: Int, _ chosen: (T) -> Bool) -> [T] { if let x = l.dropFirst(n).first(where: chosen) { l.prefix(n - 1) + [x] } else { Array(l.prefix(n)) } }

    @ViewBuilder private func groups(_ f: Figures, _ currency: String) -> some View {
        let shown = every.contains("groups") ? f.groups : Array(f.groups.prefix(3)), most = f.groups[0].cents
        heading("By group")
        ForEach(shown, id: \.key) { t in
            let bar = Bar(name: name(t.key) ?? "A group you left", detail: times(t.count), cents: t.cents, most: most, currency: currency)
            if let g = t.key, name(g) != nil { Button { var b = by; b.group = g; narrow(b) } label: { bar }.buttonStyle(.row) } else { bar }
        }
        if shown.count < f.groups.count { all("groups", "See all \(f.groups.count) groups") }
    }
    @ViewBuilder private func people(_ f: Figures, _ currency: String) -> some View {
        let shown = every.contains("people") ? f.people : Array(f.people.prefix(3)), most = f.people[0].cents
        heading("Who you split with")
        ForEach(shown, id: \.key) { t in
            Button { var b = by; b.person = t.key; narrow(b) } label: { Bar(name: store.name(t.key), detail: "\(times(t.count)) together", cents: t.cents, most: most, currency: currency, person: t.key) }.buttonStyle(.row)
        }
        if shown.count < f.people.count { all("people", "See all \(f.people.count) people") }
        Text("\(by.whole ? "The whole bills" : "Your share") of the expenses you were in together. One expense counts for each person in it.").font(.footnote).foregroundStyle(Color.muted).padding(.top, 6)
    }
}

/// A name, what was spent, and a bar against the biggest.
private struct Bar: View {
    var name: String
    var detail: String
    var cents: Int
    var most: Int
    var currency: String
    var person: String?
    var body: some View {
        HStack(spacing: 12) {
            if let person { Avatar(id: person, name: name, size: 38) }
            VStack(alignment: .leading, spacing: 6) {
                Ends { Text(name).foregroundStyle(Color.ink) } tail: { Text(cents.moneyShort(currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink) }
                HStack(spacing: 12) {
                    Capsule().fill(Color.raised).frame(height: 4).overlay(alignment: .leading) { GeometryReader { g in Capsule().fill(Color.ink).frame(width: max(4, g.size.width * CGFloat(cents) / CGFloat(max(1, most)))) } }.accessibilityHidden(true)
                    Text(detail).font(.footnote).foregroundStyle(Color.muted).fixedSize()
                }
            }
        }
        .padding(.vertical, 10).contentShape(.rect).accessibilityElement(children: .combine)
    }
}

/// What was added up, largest first: asked of the server, which goes further back, with this phone's own until it answers.
private struct Spent: View {
    @Environment(Store.self) private var store
    var q: SpendQuestion
    var days: DaySpan
    var served: Bool
    var phone: [Counted]
    var most: Int?
    var from: String
    @State private var got: [Counted]?
    @State private var gotFor: Asked?
    private struct Asked: Hashable { var q: SpendQuestion; var days: DaySpan; var served: Bool }
    private struct Load: Hashable { var asked: Asked; var at: Date? }
    private nonisolated struct R: Decodable, Sendable { var expenses: [Expense] }

    var body: some View {
        let asked = Asked(q: q, days: days, served: served)
        let rows = gotFor == asked ? got ?? [] : phone.filter { days.contains($0.day) }
        VStack(spacing: 0) {
            ForEach(most.map { Array(rows.prefix($0)) } ?? rows) { r in
                RouteLink(place: .expense(r.id), from: from) {
                    HStack(spacing: 12) {
                        CategoryDisc(category: r.e.category, size: 38)
                        Ends {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(r.e.description).foregroundStyle(Color.ink)
                                Text([Day.label(Day.date(r.e.expenseDate)), store.group(r.e.groupId)?.name].compactMap { $0 }.joined(separator: " · ")).font(.footnote).foregroundStyle(Color.muted)
                            }
                        } tail: { Text(r.cents.moneyShort(q.currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink) }
                    }
                    .padding(.vertical, 9).accessibilityElement(children: .combine)
                }
            }
        }
        .task(id: Load(asked: asked, at: store.savedAt)) {
            guard served, let r: R = try? await store.api.get("/splits/expenses", q.list(days, limit: listed)), !Task.isCancelled else { return }
            got = r.expenses.map { Counted(e: $0, cents: $0.counts(store.myId, whole: q.by.whole)) }.filter { $0.cents > 0 }
            gotFor = asked
        }
    }
}

extension SpendColumn {
    fileprivate func title(_ week: Bool) -> String {
        let a = Day.date(from), b = Day.date(to), short = Date.FormatStyle.dateTime.day().month(.abbreviated)
        return !week ? a.formatted(.dateTime.month(.wide).year()) : from == to ? Day.label(a) : "\(a.formatted(short)) – \(b.formatted(short))"
    }
}
/// A finger slides along them; tapping the chosen one lets go.
private struct Columns: View {
    var all: [SpendColumn]
    var on: SpendColumn?
    var week: Bool
    var currency: String
    var pick: (SpendColumn?) -> Void
    @State private var width: CGFloat = 1

    var body: some View {
        let top = CGFloat(max(1, all.map(\.cents).max() ?? 1)), gap = min(8, width / CGFloat(max(1, all.count)) * 0.25)
        VStack(spacing: 6) {
            HStack(alignment: .bottom, spacing: gap) {
                ForEach(all) { c in
                    UnevenRoundedRectangle(topLeadingRadius: 6, topTrailingRadius: 6, style: .continuous).fill(c.cents == 0 ? Color.strong : .ink)
                        .frame(maxWidth: .infinity).frame(height: max(2, 132 * CGFloat(c.cents) / top)).opacity(on == nil || on == c ? 1 : 0.3)
                }
            }
            .frame(height: 132, alignment: .bottom).padding(.horizontal, gap / 2)
            .contentShape(.rect)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = max(1, $0) }
            .gesture(HoldToScrub { p in if let p, let c = at(p.x) { pick(c) } })
            .onTapGesture { p in if let c = at(p.x) { pick(c == on ? nil : c) } }
            .animation(Motion.fade, value: on)
            HStack {
                let ends = all.count < 3 ? all : [all[0], all[all.count / 2], all[all.count - 1]]
                ForEach(ends) { c in Text(label(c)); if c != ends.last { Spacer(minLength: 0) } }
            }
            .font(.footnote).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.6)
        }
        .padding(.top, 12)
        .accessibilityElement()
        .accessibilityLabel(week ? "Spending by week" : "Spending by month")
        .accessibilityValue(on.map { "\($0.title(week)), \($0.cents.moneyShort(currency)), \(times($0.count))" } ?? "Nothing chosen")
        .accessibilityAdjustableAction { d in
            let now = all.firstIndex { $0 == on } ?? (d == .increment ? -1 : all.count), i = now + (d == .increment ? 1 : -1)
            if all.indices.contains(i) { pick(all[i]) }
        }
    }
    private func at(_ x: CGFloat) -> SpendColumn? { all.isEmpty ? nil : all[max(0, min(all.count - 1, Int(x / width * CGFloat(all.count))))] }
    private func label(_ c: SpendColumn) -> String {
        let d = Day.date(c.from)
        return week ? d.formatted(.dateTime.day().month(.abbreviated)) : all.count > 12 ? d.formatted(.dateTime.month(.abbreviated).year()) : d.formatted(.dateTime.month(.abbreviated))
    }
}

// MARK: Filters

/// Group, person and category each open their own list inside the same sheet. The page behind follows every change.
private struct FilterSheet: View {
    private enum Kind: String, CaseIterable {
        case group = "Group", person = "Person", category = "Category"
        var none: String { switch self { case .group: "All groups"; case .person: "Everyone"; case .category: "All categories" } }
    }
    private struct Choice: Identifiable { var id: String; var name: String; var cents: Int }
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var by: SpendFilters
    var set: (SpendFilters) -> Void
    var figures: Figures
    var ready: Bool
    var money: [String]
    var currency: String
    var setCurrency: (String) -> Void
    var personal: Binding<Bool>?
    @State private var path: [Kind] = []
    @State private var find = ""

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    ForEach(Kind.allCases, id: \.self) { k in
                        NavigationLink(value: k) { LabeledContent(k.rawValue) { Text(chosen(k).map { id in choices(k).first { $0.id == id }?.name ?? "1 chosen" } ?? k.none) } }
                    }
                }
                .listRowBackground(Color.cell)
                Section("Count") {
                    Picker("Count", selection: Binding { by.whole } set: { var b = by; b.whole = $0; set(b) }) { Text("My share").tag(false); Text("Whole bills").tag(true) }
                        .pickerStyle(.segmented).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                }
                Section {
                    if money.count > 1 { Picker("Currency", selection: Binding { currency } set: { setCurrency($0) }) { ForEach(money, id: \.self) { Text($0) } } }
                    if let personal { Toggle("Include Personal", isOn: by.group == nil ? personal : .constant(true)).disabled(by.group != nil).tint(.owed) }
                } footer: { if personal != nil, by.group != nil { Text("One group is chosen, so this has no effect.") } }
                .listRowBackground(Color.cell)
                if by.any { Button("Clear filters") { set(SpendFilters()) }.foregroundStyle(Color.ink).listRowBackground(Color.cell) }
            }
            .scrollContentBackground(.hidden).background(Color.grouped)
            .navigationTitle("Filters").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
            .navigationDestination(for: Kind.self) { list($0) }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                Button(!ready ? "Show" : figures.count == 0 ? "No expenses match" : "Show \(times(figures.count)), \(figures.total.moneyShort(currency))") { dismiss() }
                    .buttonStyle(.main).padding(.horizontal, 16).padding(.vertical, 10).background(Color.grouped)
            }
        }
        .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }

    @ViewBuilder private func list(_ k: Kind) -> some View {
        let all = choices(k), hits = find.isEmpty ? all : all.filter { $0.name.localizedStandardContains(find) }
        let rows = List {
            if find.isEmpty { row(k, nil) { Text(k.none).foregroundStyle(Color.ink) } }
            ForEach(hits) { c in
                row(k, c.id) {
                    switch k {
                    case .group: if let g = store.group(c.id) { GroupTile(type: g.type, size: 36) }
                    case .person: Avatar(id: c.id, name: c.name, size: 36)
                    case .category: if let x = Category(rawValue: c.id) { CategoryDisc(category: x, size: 36) }
                    }
                    Ends { Text(c.name).foregroundStyle(Color.ink) } tail: { if c.cents > 0 { Text(c.cents.moneyShort(currency)).monospacedDigit().foregroundStyle(Color.muted) } }
                }
            }
            if hits.isEmpty { Text("No matches").foregroundStyle(Color.muted).listRowBackground(Color.clear) }
        }
        .scrollContentBackground(.hidden).background(Color.grouped).navigationTitle(k.rawValue).navigationBarTitleDisplayMode(.inline).onDisappear { find = "" }
        if all.count > 8 { rows.searchable(text: $find, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find a \(k.rawValue.lowercased())") } else { rows }
    }
    private func row(_ k: Kind, _ id: String?, @ViewBuilder _ label: () -> some View) -> some View {
        let on = chosen(k) == id
        return Button { choose(k, id) } label: {
            HStack(spacing: 12) { label(); Spacer(minLength: 0); if on { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(Color.ink).accessibilityHidden(true) } }.frame(minHeight: 40).contentShape(.rect)
        }
        .buttonStyle(.row).accessibilityAddTraits(on ? .isSelected : []).listRowBackground(Color.cell)
    }

    private func chosen(_ k: Kind) -> String? { switch k { case .group: by.group; case .person: by.person; case .category: by.category?.rawValue } }
    private func choose(_ k: Kind, _ id: String?) {
        var b = by
        switch k { case .group: b.group = id; case .person: b.person = id; case .category: b.category = id.flatMap(Category.init(rawValue:)) }
        set(b); path = []
    }
    /// Most spent first, then A to Z.
    private func choices(_ k: Kind) -> [Choice] {
        let l: [Choice] = switch k {
        case .group: store.groups.map { g in Choice(id: g.id, name: g.type == .personal ? "Personal" : g.name, cents: figures.groups.first { $0.key == g.id }?.cents ?? 0) }
        case .person: store.people.map { p in Choice(id: p.userId, name: p.displayName, cents: figures.people.first { $0.key == p.userId }?.cents ?? 0) }
        case .category: Category.allCases.map { c in Choice(id: c.rawValue, name: c.label, cents: figures.categories.first { $0.key == c }?.cents ?? 0) }
        }
        return l.sorted { $0.cents != $1.cents ? $0.cents > $1.cents : $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }
}
