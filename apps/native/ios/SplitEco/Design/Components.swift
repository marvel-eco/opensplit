import SwiftUI

extension EnvironmentValues {
    /// Where zoom transitions start from, shared by a whole tab.
    @Entry var zoom: Namespace.ID?
    /// The page has the Add button, so its list ends above it.
    @Entry var adds = true
}

/// A place in a tab. `from` is the list that opened it, so an expense can grow out of its row and shrink back.
nonisolated struct Route: Hashable {
    enum Place: Hashable {
        case group(String), matching(String), expense(String), person(String), balances(String), events(String), event(String, group: String), all, account, insights(group: String? = nil, category: Category? = nil), notifications, search
        case profile, upi, budgets, recurring, bills, importing, look, alerts, connectors
        /// Pages where adding an expense makes sense.
        var adds: Bool { switch self { case .group, .person, .event, .all: true; default: false } }
    }
    var place: Place
    var from: String
}

struct RouteLink<Label: View>: View {
    @Environment(Navigator.self) private var nav
    @Environment(\.zoom) private var zoom
    var place: Route.Place
    var from: String
    @ViewBuilder var label: Label
    var body: some View {
        Button { nav.push(place, from: from) } label: { label.contentShape(.rect) }
            .buttonStyle(.row)
            .modifier(ZoomSource(id: AnyHashable(Route(place: place, from: from)), zoom: zoom))
    }
}
struct ZoomSource: ViewModifier {
    var id: AnyHashable
    var zoom: Namespace.ID?
    init(id: some Hashable, zoom: Namespace.ID?) { self.id = AnyHashable(id); self.zoom = zoom }
    func body(content: Content) -> some View {
        if let zoom { content.matchedTransitionSource(id: id, in: zoom) } else { content }
    }
}

/// A row that gives under the finger.
struct RowStyle: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View {
        c.label
            .scaleEffect(c.isPressed ? 0.975 : 1)
            .opacity(c.isPressed ? 0.7 : 1)
            .animation(Motion.snap, value: c.isPressed)
    }
}
extension ButtonStyle where Self == RowStyle { static var row: RowStyle { RowStyle() } }

/// The one solid button on a screen.
struct MainStyle: ButtonStyle {
    @Environment(\.isEnabled) private var on
    func makeBody(configuration c: Configuration) -> some View {
        c.label
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: 54)
            .foregroundStyle(on ? Color.onAction : .muted)
            .background(on ? Color.action : .raised, in: .capsule)
            .scaleEffect(c.isPressed ? 0.97 : 1)
            .animation(Motion.snap, value: c.isPressed)
            .animation(Motion.snap, value: on)
    }
}
extension ButtonStyle where Self == MainStyle { static var main: MainStyle { MainStyle() } }

struct QuietStyle: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View {
        c.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Color.ink)
            .padding(.horizontal, 14)
            .frame(minHeight: 36)
            .background(Color.raised, in: .capsule)
            .scaleEffect(c.isPressed ? 0.94 : 1)
            .animation(Motion.snap, value: c.isPressed)
            .frame(minHeight: 44)
            .contentShape(.rect)
    }
}
extension ButtonStyle where Self == QuietStyle { static var quiet: QuietStyle { QuietStyle() } }

struct Avatar: View {
    var id: String
    var name: String
    var url: String?
    var size: CGFloat = 40
    var body: some View {
        let i = Tint.index(id)
        ZStack {
            Circle().fill(Tint.fill(i))
            let letters = Tint.initials(name)
            if letters.isEmpty { Image(systemName: "person.fill").font(.system(size: size * 0.42)).foregroundStyle(Tint.text(i)) }
            else { Text(letters).font(.system(size: size * 0.38, weight: .semibold)).foregroundStyle(Tint.text(i)) }
            if let url, let u = URL(string: url) {
                if url.hasPrefix("data:"), let d = try? Data(contentsOf: u), let img = UIImage(data: d) { Image(uiImage: img).resizable().scaledToFill() }
                else if url.hasPrefix("https:") { AsyncImage(url: u, transaction: .init(animation: Motion.fade)) { $0.image?.resizable().scaledToFill() } }
            }
        }
        .frame(width: size, height: size)
        .clipShape(.circle)
        .accessibilityHidden(true)
    }
}

struct AvatarStack: View {
    var members: [Member]
    var size: CGFloat = 26
    var body: some View {
        HStack(spacing: -size * 0.16) {
            ForEach(members.prefix(4)) { m in
                Avatar(id: m.userId, name: m.displayName, url: m.avatarUrl, size: size).overlay(Circle().stroke(Color.page, lineWidth: 2))
            }
            if members.count > 4 {
                Text("+\(members.count - 4)").font(.system(size: size * 0.4, weight: .semibold)).foregroundStyle(Color.ink2)
                    .frame(width: size, height: size).background(Color.raised, in: .circle).overlay(Circle().stroke(Color.page, lineWidth: 2))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(members.map(\.displayName).joined(separator: ", "))
    }
}

struct GroupTile: View {
    var type: GroupType
    var size: CGFloat = 48
    var body: some View {
        RoundedRectangle(cornerRadius: size * 0.29, style: .continuous)
            .fill(LinearGradient(colors: type.gradient, startPoint: .topLeading, endPoint: .bottomTrailing))
            .frame(width: size, height: size)
            .overlay { Image(systemName: type.symbol).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(.white) }
            .accessibilityHidden(true)
    }
}

struct CategoryDisc: View {
    var category: Category
    var size: CGFloat = 40
    var body: some View {
        Circle().fill(category.color).frame(width: size, height: size)
            .overlay { Image(systemName: category.symbol).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(Color(hex: 0x14161A)) }
            .contentTransition(.symbolEffect(.replace))
            .accessibilityHidden(true)
    }
}

/// What a row says and what it's worth: side by side, or one above the other
/// when the text is too big to share a line.
struct Ends<Lead: View, Tail: View>: View {
    @Environment(\.dynamicTypeSize) private var size
    @ViewBuilder var lead: Lead
    @ViewBuilder var tail: Tail
    var body: some View {
        let big = size.isAccessibilitySize
        (big ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(spacing: 8))) {
            lead.lineLimit(big ? 3 : 1).frame(maxWidth: .infinity, alignment: .leading)
            tail
        }
    }
}

/// "owes you ₹70" at the end of a row.
struct RowMoney: View {
    @Environment(\.dynamicTypeSize) private var size
    var cents: Int
    var currency: String
    var label: String?
    var color: Color?
    var body: some View {
        VStack(alignment: size.isAccessibilitySize ? .leading : .trailing, spacing: 1) {
            if let label { Text(label).font(.footnote) }
            Text(cents.moneyShort(currency)).font(.body.weight(.semibold)).monospacedDigit().contentTransition(.numericText(value: Double(cents)))
        }
        .foregroundStyle(color ?? .money(cents))
        .lineLimit(1)
        .fixedSize()
    }
}
/// What stands between you and someone, or a group.
struct Owing: View {
    var money: SplitEco.Money?
    var body: some View {
        if let m = money, m.amountCents != 0 { RowMoney(cents: m.amountCents, currency: m.currency, label: m.amountCents > 0 ? "owes you" : "you owe") }
        else { Text("settled up").font(.footnote).foregroundStyle(Color.muted) }
    }
}

struct LiveDot: View {
    @State private var on = false
    var body: some View {
        Circle().fill(Color.owed).frame(width: 8, height: 8).opacity(on ? 0.35 : 1)
            .onAppear { if !Motion.still { withAnimation(.easeInOut(duration: 0.9).repeatForever()) { on = true } } }
            .accessibilityHidden(true)
    }
}

/// Round a row's picture while it is saved. It keeps still with Reduce Motion on.
private struct SavingRing: View {
    @State private var turned = false
    var body: some View {
        Circle().trim(from: 0, to: Motion.still ? 1 : 0.7).stroke(Color.ink, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
            .rotationEffect(.degrees(turned ? 360 : 0)).frame(width: 42, height: 42).accessibilityHidden(true)
            .onAppear { if !Motion.still { withAnimation(.linear(duration: 0.9).repeatForever(autoreverses: false)) { turned = true } } }
    }
}

struct ExpenseRow: View {
    @Environment(Store.self) private var store
    var expense: Expense
    /// On someone's page: the amount is what the expense means between the two of you, and the line says where it was.
    var other: String?
    /// How far saving it has come, and for a moment after, that it is.
    var sent: Sending?
    var ticked = false
    /// The ring comes only if the answer isn't there when the sheet lands, and then stays long enough to be seen.
    @State private var ring = false
    @State private var tick = false
    @State private var since = Date.now

    private var going: Bool { sent.map { $0.state == .saving && $0.saved == nil } ?? false }
    private var status: String? {
        if ring || going { return "Saving\u{2026}" }
        if tick { return "Saved" }
        guard let sent, sent.state != .saving else { return nil }
        return "\(sent.saved != nil ? "Photo or repeat not saved yet" : sent.change ? "Change not saved" : "Not saved yet") · \(sent.why)"
    }
    private func follow() async {
        if going {
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled else { return }
            since = .now
            withAnimation(Motion.fade) { ring = true }
        } else {
            let left = 0.6 - Date.now.timeIntervalSince(since)
            if ring, left > 0 { try? await Task.sleep(for: .seconds(left)) }
            guard !Task.isCancelled else { return }
            withAnimation(Motion.menu) { ring = false; tick = ticked }
            if ticked { try? await Task.sleep(for: .milliseconds(1500)); guard !Task.isCancelled else { return }; withAnimation(Motion.fade) { tick = false } }
        }
    }

    var body: some View {
        let me = store.myId, net = expense.net(for: me), mine = expense.groupId != nil && expense.groupId == store.personal?.id
        let involved = expense.shares.contains { $0.userId == me } || expense.payers.contains { $0.userId == me }
        let amount = expense.amountCents.moneyShort(expense.currency), day = Day.date(expense.expenseDate)
        HStack(spacing: 12) {
            VStack(spacing: 0) {
                Text(day.formatted(.dateTime.month(.abbreviated))).font(.caption)
                Text(day.formatted(.dateTime.day())).font(.body.weight(.semibold)).monospacedDigit()
            }
            .foregroundStyle(Color.muted).frame(minWidth: 28)
            CategoryDisc(category: expense.category, size: 42)
                .overlay { if ring { SavingRing().transition(.opacity) } }
                .overlay {
                    if tick {
                        Image(systemName: "checkmark").font(.system(size: 18, weight: .bold)).foregroundStyle(Color.page).frame(width: 42, height: 42).background(Color.owed, in: .circle)
                            .transition(Motion.still ? .opacity : .scale(scale: 0.4).combined(with: .opacity))
                    }
                }
            Ends { VStack(alignment: .leading, spacing: 2) {
                Text(expense.description).font(.body).foregroundStyle(Color.ink)
                if let status { Text(status).font(.footnote).foregroundStyle(sent.map { $0.state != .saving } ?? false ? Color.owe : .muted) }
                else { Text((mine ? amount : "\(store.first(expense.paidByUserId)) paid \(amount)") + (other == nil ? "" : " · \(store.group(expense.groupId)?.name ?? "No group")") + (expense.isOpen ? " · unfinished" : ""))
                    .font(.footnote).foregroundStyle(Color.muted) }
            } } tail: {
            if expense.isOpen {
                HStack(spacing: 6) { LiveDot(); Text("Open").font(.footnote.weight(.semibold)).foregroundStyle(Color.ink) }
                    .padding(.horizontal, 10).frame(minHeight: 28).background(Color.raised, in: .capsule)
            } else if mine { EmptyView() }
            else if let other {
                let cents = expense.between(me, other)
                if cents == 0 { Text("even").font(.footnote).foregroundStyle(Color.muted) } else { RowMoney(cents: cents, currency: expense.currency, label: cents > 0 ? "owes you" : "you owe") }
            }
            else if !involved { Text("not in it").font(.footnote).foregroundStyle(Color.muted) }
            else if net == 0 { Text("settled up").font(.footnote).foregroundStyle(Color.muted) }
            else { RowMoney(cents: net, currency: expense.currency, label: net > 0 ? "you get" : "your share") }
            }
        }
        .padding(.vertical, 10)
        .task(id: [going, ticked]) { await follow() }
        .onChange(of: status) { if let status { AccessibilityNotification.Announcement(status).post() } }
        .accessibilityElement(children: .combine)
    }
}

struct ActivityRow: View {
    @Environment(\.dynamicTypeSize) private var size
    @Environment(Store.self) private var store
    var item: ActivityItem
    var body: some View {
        HStack(spacing: 12) {
            icon
            Ends { VStack(alignment: .leading, spacing: 2) {
                Text(title).foregroundStyle(Color.ink).lineLimit(size.isAccessibilitySize ? 4 : 2)
                Text(subtitle).font(.footnote).foregroundStyle(Color.muted)
            } } tail: { money }
        }
        .padding(.vertical, 9)
        .accessibilityElement(children: .combine)
    }
    private func who(_ id: String?, _ name: String?) -> String {
        guard let id else { return name ?? "Someone" }
        return id == store.myId ? "You" : name?.split(separator: " ").first.map(String.init) ?? store.first(id)
    }
    private var actor: String { who(item.actorUserId, item.actorName) }
    private var title: String {
        if item.kind == "settlement" {
            let to = who(item.toUserId, item.toName)
            return item.toUserId == nil ? item.title : "\(who(item.fromUserId, item.fromName)) paid \(to == "You" ? "you" : to)"
        }
        let what = item.expenseTitle ?? item.title
        if item.kind == "comment" { return "\(actor) commented on \(what)" }
        return open ? "\(actor) started an open split" : "\(actor) added \(what)"
    }
    private var open: Bool { store.expense(item.expenseId ?? "")?.isOpen == true }
    private var subtitle: String {
        switch item.kind {
        case "comment": "“\(item.subtitle)”"
        case "settlement": item.groupName ?? "Payment"
        default: (open ? [item.expenseTitle ?? item.title, item.groupName] : [item.groupName ?? "Just you"]).compactMap { $0 }.joined(separator: " · ")
        }
    }
    @ViewBuilder private var icon: some View {
        switch item.kind {
        case "comment": disc("bubble.left.fill")
        case "settlement": disc("arrow.left.arrow.right")
        default: CategoryDisc(category: item.category ?? .general)
        }
    }
    private func disc(_ s: String) -> some View {
        Circle().fill(Color.raised).frame(width: 40, height: 40).overlay { Image(systemName: s).font(.system(size: 15, weight: .semibold)).foregroundStyle(Color.ink2) }
    }
    @ViewBuilder private var money: some View {
        if let cur = item.currency, let amount = item.amountCents, item.kind != "comment" {
            if item.kind == "settlement" {
                RowMoney(cents: amount, currency: cur, label: item.fromUserId == store.myId ? "you paid" : item.toUserId == store.myId ? "you received" : nil, color: .ink)
            } else if let net = item.myNetCents, net != 0 {
                RowMoney(cents: net, currency: cur, label: net > 0 ? "you get" : "your share")
            } else { RowMoney(cents: amount, currency: cur, color: .muted) }
        }
    }
}

struct SectionTitle<Trailing: View>: View {
    var text: String
    @ViewBuilder var trailing: Trailing
    var body: some View {
        HStack { Text(text).font(.title3.weight(.semibold)).foregroundStyle(Color.ink).accessibilityAddTraits(.isHeader); Spacer(); trailing }
    }
}
extension SectionTitle where Trailing == EmptyView { init(_ text: String) { self.init(text: text) { EmptyView() } } }

/// The small heading over a list.
struct ListHeading: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.subheadline.weight(.semibold)).foregroundStyle(Color.muted).textCase(nil)
            .frame(maxWidth: .infinity, alignment: .leading).accessibilityAddTraits(.isHeader)
    }
}

struct EmptyNote: View {
    var title: String
    var note: String
    var action: String?
    var run: () -> Void = {}
    var body: some View {
        VStack(spacing: 8) {
            BrandCoin(gap: 0, size: 64).padding(.bottom, 8)
            Text(title).font(.title3.weight(.semibold)).foregroundStyle(Color.ink)
            Text(note).font(.subheadline).foregroundStyle(Color.muted)
            if let action { Button(action, action: run).buttonStyle(.main).padding(.top, 14).frame(maxWidth: 240) }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: 300).frame(maxWidth: .infinity).padding(.vertical, 50)
    }
}

/// Every list's other states: loading, failed, empty and offline.
struct Gate<Content: View>: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var home = false
    var empty = false
    @ViewBuilder var content: Content
    var body: some View {
        if !store.loaded, store.failed {
            EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { store.failed = false; Task { await store.refresh() } }.plainRow()
        } else if !store.loaded { Skeleton(home: home).plainRow() }
        else if empty {
            EmptyNote(title: home ? "Welcome to SplitEco" : "Nothing here yet",
                note: home ? "Start a group for a trip or your flat, then add what you spend." : "Expenses you share show up here with what you owe each other.",
                action: "Add an expense") { nav.compose(.expense(group: nil, person: nil)) }.plainRow()
        } else {
            if store.offline, let t = store.savedAt {
                Text("You're offline. Showing what was saved at \(t.formatted(date: Calendar.current.isDateInToday(t) ? .omitted : .abbreviated, time: .shortened)).")
                    .font(.footnote).foregroundStyle(Color.muted).frame(maxWidth: .infinity).multilineTextAlignment(.center)
                    .padding(.horizontal, 14).padding(.vertical, 10).background(Color.card, in: .rect(cornerRadius: 14)).padding(.vertical, 6).padding(.horizontal, home ? 20 : 0).plainRow()
            }
            content
        }
    }
}
struct Skeleton: View {
    var home: Bool
    @State private var dim = false
    var body: some View {
        VStack(alignment: .leading, spacing: 26) {
            if home {
                VStack(alignment: .leading, spacing: 10) { bar(90, 15); bar(190, 40); Color.raised.frame(height: 132).clipShape(.rect(cornerRadius: 20)).padding(.top, 24) }
            }
            ForEach(0..<6, id: \.self) { i in
                HStack(spacing: 12) { Circle().fill(Color.raised).frame(width: 42, height: 42); VStack(alignment: .leading, spacing: 8) { bar([190, 140, 220][i % 3], 14); bar(110, 11) } }
            }
        }
        .padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading)
        .opacity(dim ? 0.5 : 1)
        .onAppear { if !Motion.still { withAnimation(.easeInOut(duration: 0.8).repeatForever()) { dim = true } } }
        .accessibilityElement().accessibilityLabel("Loading")
    }
    private func bar(_ w: CGFloat, _ h: CGFloat) -> some View { RoundedRectangle(cornerRadius: h / 2.6).fill(Color.raised).frame(width: w, height: h) }
}

extension View {
    /// A list row that sits straight on the page.
    func plainRow(_ inset: CGFloat = 20) -> some View {
        listRowInsets(EdgeInsets(top: 0, leading: inset, bottom: 0, trailing: inset)).listRowSeparator(.hidden).listRowBackground(Color.clear)
    }
    /// A main page: room for the Add button where it floats, and the coin when you pull down.
    func mainPage(pulls: Bool = true) -> some View { modifier(MainPage(pulls: pulls)) }
    /// Glass where the phone has it, a solid surface before.
    @ViewBuilder func glassy(_ shape: some Shape) -> some View {
        if #available(iOS 26, *) { glassEffect(.regular.interactive(), in: shape) } else { background(Color.card, in: shape).overlay(shape.stroke(Color.line, lineWidth: 1)) }
    }
}

/// Pull to refresh with the coin: its halves close as you pull, and beat while it loads.
struct MainPage: ViewModifier {
    @Environment(Store.self) private var store
    @Environment(\.adds) private var adds
    var pulls: Bool
    @State private var pull = 0.0
    @State private var armed = false
    @State private var loading = false
    @State private var beat = 0.0
    /// 150 pt of finger travel, after the scroll view's own resistance.
    private let reach = 74.0

    func body(content: Content) -> some View {
        content
            .scrollIndicators(.hidden)
            .scrollContentBackground(.hidden)
            .contentMargins(.bottom, adds && !Navigator.addsInBar ? 84 : 24, for: .scrollContent)
            .safeAreaInset(edge: .top, spacing: 0) { Color.clear.frame(height: loading ? 48 : 0) }
            .background(Color.page)
            .onScrollGeometryChange(for: Double.self) { g in
                // The bounce at the end of a list is not scrolling back up.
                min(g.contentOffset.y + g.contentInsets.top, max(0, g.contentSize.height + g.contentInsets.top + g.contentInsets.bottom - g.containerSize.height))
            } action: { _, y in
                guard pulls, !loading else { return }
                pull = max(0, -y)
                if pull >= reach, !armed { armed = true; Haptics.bump() } else if pull < reach { armed = false }
            }
            .onScrollPhaseChange { old, new in
                if old == .interacting, new != .interacting, armed, !loading { armed = false; load() }
            }
            .overlay(alignment: .top) {
                if pull > 1 || loading {
                    BrandCoin(gap: loading ? beat : 2.6 * (1 - min(1, pull / reach)), size: 34)
                        .opacity(loading ? 1 : min(1, pull / reach * 1.6))
                        .offset(y: loading ? 7 : min(34, pull * 0.45) - 26)
                        .allowsHitTesting(false)
                }
            }
            .accessibilityAction(named: "Refresh") { if pulls, !loading { load() } }
    }

    private func load() {
        withAnimation(Motion.page) { loading = true }
        Task {
            async let done: Void = store.refresh()
            for _ in 0..<2 {
                withAnimation(.easeInOut(duration: 0.26)) { beat = Motion.still ? 0 : 1.3 }
                try? await Task.sleep(for: .milliseconds(260))
                withAnimation(.easeInOut(duration: 0.26)) { beat = 0 }
                try? await Task.sleep(for: .milliseconds(260))
            }
            await done
            withAnimation(Motion.page) { loading = false; pull = 0 }
        }
    }
}

struct ToastView: View {
    @Environment(Store.self) private var store
    var body: some View {
        VStack {
            if let t = store.toast {
                HStack(spacing: 14) {
                    if t.failed { Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Color.owe) }
                    Text(t.text).font(.subheadline.weight(.medium)).foregroundStyle(Color.ink).fixedSize(horizontal: false, vertical: true)
                    if let undo = t.undo {
                        Button("Undo") { withAnimation(Motion.menu) { store.toast = nil }; undo() }
                            .font(.subheadline.weight(.bold)).foregroundStyle(Color.ink).frame(minHeight: 44).contentShape(.rect)
                    }
                }
                .padding(.horizontal, 20).frame(minHeight: 46)
                .glassy(.capsule)
                .padding(.horizontal, 24)
                .transition(Motion.still ? .opacity : .move(edge: .top).combined(with: .opacity).combined(with: .scale(scale: 0.9)))
                .task(id: t.id) {
                    AccessibilityNotification.Announcement(t.text).post()
                    try? await Task.sleep(for: .seconds(t.undo != nil ? 5 : t.failed ? 4 : 2.4))
                    if !Task.isCancelled { withAnimation(Motion.menu) { store.toast = nil } }
                }
            }
            Spacer()
        }
        .padding(.top, 50) // Clear of the buttons in the top bar.
        .allowsHitTesting(store.toast != nil)
    }
}

/// An icon with a full 44 pt to press.
struct IconButton: View {
    var label: String
    var symbol: String
    var run: () -> Void
    init(_ label: String, _ symbol: String, run: @escaping () -> Void) { self.label = label; self.symbol = symbol; self.run = run }
    var body: some View {
        Button(action: run) { Image(systemName: symbol).frame(width: 44, height: 44).contentShape(.rect) }.accessibilityLabel(label)
    }
}
