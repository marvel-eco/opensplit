import Contacts
import SwiftUI

/// Who an expense is with. It opens on up to four ready answers from your own past splits, each with its reason; nobody is picked until one is tapped.
/// One line finds anyone else, and a group that everyone picked is in is offered, never chosen for you.
struct WhoSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    /// The group in use now, and whom it is with when there is none.
    var group: String?
    @State var picked: [String]
    var category: Category
    var groups: [SplitGroup]
    /// Off for an expense that is in a group already: it can only move to another group.
    var people = true
    var personal = true
    var use: (SplitGroup) -> Void
    /// Nobody means Personal.
    var done: ([String]) -> Void

    private enum Tab: String, CaseIterable { case people = "People", groups = "Groups" }
    @State private var typed = ""
    /// Everyone, A to Z.
    @State private var browse: Tab?
    /// "See all 7": the groups these people share, as a list of its own.
    @State private var every: [String] = []
    @State private var busy: String?
    @State private var reading = false
    @State private var refused = false
    @State private var detent = PresentationDetent.medium
    @FocusState private var focused: Bool

    private enum Face { case one(String, String, String?), many([(id: String, name: String)]), group(GroupType), symbol(String) }
    /// A row. `ticked` is nil where a tap chooses and closes.
    private struct Choice: Identifiable { var id: String; var title: String; var sub: String?; var ticked: Bool?; var now = false; var face: Face; var act: () -> Void }
    private struct Part: Identifiable { var id: String; var title: String?; var rows: [Choice]; var more: (label: String, run: () -> Void)? }

    init(group: String?, picked: [String], category: Category, groups: [SplitGroup], people: Bool, personal: Bool, use: @escaping (SplitGroup) -> Void, done: @escaping ([String]) -> Void) {
        self.group = group; _picked = State(initialValue: picked); self.category = category; self.groups = groups; self.people = people; self.personal = personal; self.use = use; self.done = done
        if !people { _browse = State(initialValue: .groups) }
    }

    private var me: String { store.myId }
    private var q: String { typed.trimmingCharacters(in: .whitespaces) }
    private var calm: Bool { browse == nil && q.isEmpty && every.isEmpty }
    private var everyone: [Friend] {
        var seen: Set<String> = [me]
        return (store.people + store.groups.flatMap { $0.members.map { Friend(userId: $0.userId, displayName: $0.displayName, avatarUrl: $0.avatarUrl) } } + picked.map { Friend(userId: $0, displayName: store.name($0)) }).filter { seen.insert($0.userId).inserted }
    }

    var body: some View {
        let parts = self.parts
        NavigationStack {
            List {
                if people, browse != nil, every.isEmpty {
                    Picker("Show", selection: Binding { browse ?? .people } set: { browse = $0; Haptics.tick() }) { ForEach(Tab.allCases, id: \.self) { Text($0.rawValue).tag($0) } }
                        .pickerStyle(.segmented).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                }
                ForEach(parts) { p in
                    if p.title != nil || !p.rows.isEmpty {
                        Section { ForEach(p.rows) { row($0) } } header: { if let t = p.title { heading(t, p.more) } }.listRowBackground(Color.cell)
                    }
                }
                if browse != nil, parts.allSatisfy(\.rows.isEmpty) {
                    Text(q.isEmpty ? (browse == .people ? "Nobody here yet" : "No groups yet") : "Nothing called \u{201c}\(q)\u{201d}").foregroundStyle(Color.muted).frame(maxWidth: .infinity).padding(.vertical, 24).listRowBackground(Color.clear)
                }
                if !q.isEmpty, browse == nil, store.contacts == nil { Section { contactsNote }.listRowBackground(Color.cell) }
            }
            .listSectionSpacing(.compact).scrollContentBackground(.hidden).background(Color.grouped).scrollDismissesKeyboard(.interactively)
            .animation(Motion.snap, value: picked).animation(Motion.fade, value: calm)
            .safeAreaInset(edge: .bottom, spacing: 0) { bottom(parts) }
            .navigationTitle(people ? "Who\u{2019}s in this?" : "Which group?").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if people, !calm { Button("Back", systemImage: "chevron.backward") { if every.isEmpty { browse = nil; typed = "" } else { every = [] } } }
                    else { Button("Close", systemImage: "xmark") { dismiss() } }
                }
                if people, calm { ToolbarItem(placement: .primaryAction) { Button("Browse everyone", systemImage: "list.bullet") { Haptics.tick(); browse = .people } } }
            }
        }
        .presentationDetents([.medium, .large], selection: $detent).presentationDragIndicator(.visible)
        .onChange(of: focused) { if focused { detent = .large } }
        .onChange(of: browse) { if browse != nil { detent = .large } }
        // Contacts allowed before: have them ready for typing. It never asks for permission here.
        .task { if people, store.contacts == nil, allowed { try? await store.findContacts() } }
    }

    private func heading(_ t: String, _ more: (label: String, run: () -> Void)?) -> some View {
        HStack {
            Text(t).accessibilityAddTraits(.isHeader); Spacer()
            if let more { Button(more.label, action: more.run).fontWeight(.semibold).foregroundStyle(Color.ink).frame(minHeight: 44) }
        }
        .font(.subheadline).foregroundStyle(Color.muted).textCase(nil)
    }
    private func row(_ c: Choice) -> some View {
        Button(action: c.act) {
            HStack(spacing: 12) {
                switch c.face {
                case .one(let id, let name, let url): Avatar(id: id, name: name, url: url, size: 40)
                case .many(let l): faces(l, 28)
                case .group(let t): GroupTile(type: t, size: 40)
                case .symbol(let s): Image(systemName: s).font(.system(size: 17, weight: .semibold)).foregroundStyle(Color.ink).frame(width: 40, height: 40).background(Color.raised, in: .circle).accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 1) {
                    Text(c.title).foregroundStyle(Color.ink)
                    if let s = c.sub { Text(s).font(.footnote).foregroundStyle(Color.muted) }
                }
                .lineLimit(2)
                Spacer(minLength: 0)
                if let on = c.ticked { Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title2).foregroundStyle(on ? Color.action : .strong).contentTransition(.symbolEffect(.replace)).accessibilityHidden(true) }
                else if c.id == busy { ProgressView() }
                else if c.now { Label("Now", systemImage: "checkmark").font(.footnote.weight(.semibold)).foregroundStyle(Color.muted) }
            }
            .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.row).accessibilityAddTraits(c.ticked == true || c.now ? .isSelected : [])
    }
    private func faces(_ l: [(id: String, name: String)], _ size: CGFloat) -> some View {
        HStack(spacing: -size / 3) { ForEach(l.prefix(3), id: \.id) { Avatar(id: $0.id, name: $0.name, size: size).overlay(Circle().stroke(Color.cell, lineWidth: 2)) } }.accessibilityHidden(true)
    }

    // MARK: The line for anyone else

    private func bottom(_ parts: [Part]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            let offered = browse != nil && every.isEmpty ? sharedGroups(picked, groups: groups, expenses: store.expenses, me: me) : []
            if let g = offered.first {
                HStack {
                    Button { take(g) } label: { HStack(spacing: 10) { GroupTile(type: g.type, size: 26); Text("Use \(g.name), all \(g.members.count)").lineLimit(1); Spacer(minLength: 0) }.fontWeight(.medium).foregroundStyle(Color.ink).padding(.horizontal, 12).frame(minHeight: 44).background(Color.raised, in: .rect(cornerRadius: 14)) }.buttonStyle(.row)
                    if offered.count > 1 { Button("See all \(offered.count)") { every = picked }.fontWeight(.semibold).foregroundStyle(Color.ink).frame(minHeight: 44) }
                }
            }
            if people, !picked.isEmpty { ViewThatFits(in: .vertical) { tokens; ScrollView { tokens } }.frame(maxHeight: 96) }
            HStack(spacing: 8) {
                HStack(spacing: 4) {
                    TextField(browse != nil ? "Type to narrow it down" : picked.isEmpty ? "Someone else? Type a name or group" : "Anyone else?", text: $typed)
                        .focused($focused).submitLabel(.done).autocorrectionDisabled().textInputAutocapitalization(.words).foregroundStyle(Color.ink).onSubmit { submit(parts) }.onChange(of: typed) { every = [] }
                    if !typed.isEmpty { IconButton("Clear", "xmark.circle.fill") { typed = "" }.foregroundStyle(Color.muted) }
                }
                .padding(.leading, 16).padding(.trailing, typed.isEmpty ? 16 : 2).frame(minHeight: 48).background(Color.raised, in: .capsule)
                if people, !picked.isEmpty {
                    Button { finish(picked) } label: { Image(systemName: "checkmark").fontWeight(.bold).foregroundStyle(Color.onAction).frame(width: 48, height: 48).background(Color.action, in: .circle) }
                        .buttonStyle(.row).accessibilityLabel("Done").transition(.scale(scale: 0.6).combined(with: .opacity))
                }
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 10).background(Color.sheet).overlay(alignment: .top) { Color.line.frame(height: 1) }
    }
    private var tokens: some View {
        Wrap(gap: 6) {
            ForEach(picked, id: \.self) { id in
                Button { toggle(id) } label: {
                    HStack(spacing: 6) { Avatar(id: id, name: store.name(id), size: 26); Text(store.first(id)).lineLimit(1); Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(Color.muted) }
                        .font(.subheadline.weight(.medium)).foregroundStyle(Color.ink).padding(.leading, 5).padding(.trailing, 11).frame(minHeight: 36).background(Color.raised, in: .capsule).frame(minHeight: 44).contentShape(.rect)
                }
                .buttonStyle(.row).accessibilityLabel("Remove \(store.name(id))")
            }
        }
    }
    /// The keyboard's Done takes what is at the top.
    private func submit(_ parts: [Part]) {
        if q.isEmpty || browse != nil { if !picked.isEmpty { finish(picked) }; return }
        guard let c = parts.first(where: { !$0.rows.isEmpty })?.rows.first else { return }
        if c.ticked == true { typed = "" } else { c.act() }
        if c.ticked != nil { focused = true }
    }

    // MARK: Contacts

    private var allowed: Bool { [.authorized, .limited].contains(CNContactStore.authorizationStatus(for: .contacts)) }
    private var contactsNote: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Look in your contacts too").fontWeight(.medium).foregroundStyle(Color.ink)
            Text(refused ? "SplitEco can't see your contacts. Allow Contacts for SplitEco in Settings, or add people by name instead."
                : "SplitEco reads the phone numbers in your contacts, scrambles them on your phone, and sends the scrambled numbers to our server to check who is already on SplitEco. Your contacts are not stored.").font(.footnote).foregroundStyle(Color.muted)
            Button(reading ? "Checking contacts…" : refused ? "Open Settings" : "Continue") {
                if refused, !allowed { openURL(URL(string: UIApplication.openSettingsURLString)!); return }
                reading = true
                Task {
                    defer { reading = false }
                    guard (try? await CNContactStore().requestAccess(for: .contacts)) == true else { refused = true; return }
                    refused = false
                    do { try await store.findContacts() } catch { store.say(error) }
                }
            }
            .buttonStyle(.quiet).disabled(reading)
        }
        .padding(.vertical, 6)
    }

    // MARK: Picking

    private func set(_ ids: [String]) { withAnimation(Motion.snap) { picked = ids }; typed = ""; every = [] }
    private func toggle(_ id: String) { Haptics.tick(); set(picked.contains(id) ? picked.filter { $0 != id } : picked + [id]) }
    private func take(_ g: SplitGroup) { Haptics.tick(); use(g); dismiss() }
    private func finish(_ ids: [String]) { Haptics.tick(); done(ids); dismiss() }
    /// Someone not in your lists yet: added by name first if they aren't on SplitEco.
    private func meet(_ c: ContactPick, row: String) {
        guard busy == nil else { return }
        busy = row
        Task {
            defer { busy = nil }
            do { let id = try await store.meet(c); Haptics.tick(); if picked.contains(id) { typed = "" } else { set(picked + [id]) } } catch { store.say(error) }
        }
    }

    // MARK: What it lists

    private func count(_ n: Int, _ one: String, _ many: String) -> String { "\(n) \(n == 1 ? one : many)" }
    private func names(_ ids: [String]) -> String { andList(ids.map(store.first)) }
    private func whole(_ g: SplitGroup) -> String { "Everyone, \(count(g.members.count, "person", "people"))" }
    private func adds(_ g: SplitGroup, _ who: [String]) -> String {
        let more = g.adds(to: who, me: me)
        if more.isEmpty { return "Exactly these people" }
        return "Adds \(more.count > 3 ? "\(more.prefix(2).map(store.first).joined(separator: ", ")) and \(more.count - 2) others" : names(more)) · \(count(g.members.count, "person", "people"))"
    }
    private func within(_ id: String) -> String? {
        let n = splitGroups(groups, me: me).count { g in g.members.contains { $0.userId == id } }
        return n == 0 ? nil : "In \(count(n, "group", "groups"))"
    }
    private func choice(_ g: SplitGroup, _ sub: String) -> Choice { Choice(id: "g\(g.id)", title: g.name, sub: sub, now: g.id == group, face: .group(g.type)) { take(g) } }
    private func choice(_ p: Friend, _ sub: String?) -> Choice { Choice(id: "p\(p.userId)", title: p.displayName, sub: sub, ticked: picked.contains(p.userId), face: .one(p.userId, p.displayName, p.avatarUrl)) { toggle(p.userId) } }
    private func alone(_ sub: String = "Only you see it") -> Choice { Choice(id: "personal", title: "Personal", sub: sub, now: group == nil ? picked.isEmpty : group == store.personal?.id, face: .symbol("person.fill")) { finish([]) } }
    /// The groups these people share: above the rest, and easy to pass by.
    private func shared(_ who: [String], most: Int, skip: [SplitGroup] = []) -> Part? {
        let list = sharedGroups(who, groups: groups, expenses: store.expenses, me: me).filter { g in !skip.contains { $0.id == g.id } }
        if list.isEmpty { return nil }
        return Part(id: "shared", title: "Groups with \(names(who))", rows: list.prefix(most).map { choice($0, adds($0, who)) }, more: list.count > most ? ("See all \(list.count)", { every = who }) : nil)
    }

    private var parts: [Part] {
        if !every.isEmpty { return [Part(id: "every", title: "Groups with \(names(every))", rows: sharedGroups(every, groups: groups, expenses: store.expenses, me: me).map { choice($0, adds($0, every)) })] }
        if let browse {
            func hit(_ n: String) -> Bool { q.isEmpty || n.localizedStandardContains(q) }
            if browse == .people { return [Part(id: "people", rows: everyone.filter { hit($0.displayName) }.sorted { $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending }.map { choice($0, within($0.userId)) })] }
            let gs = splitGroups(groups, me: me).filter { hit($0.name) }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }.map { choice($0, whole($0)) }
            return [Part(id: "groups", rows: gs + (personal && !people && hit("Personal") ? [alone()] : []))]
        }
        if !q.isEmpty { return typing }
        if !picked.isEmpty {
            let offer = shared(picked, most: 2), all = everyone
            let near = oftenWith(picked, groups: groups, me: me, most: offer == nil ? 4 : 3).compactMap { n in all.first { $0.userId == n.id }.map { choice($0, "In \(count(n.groups, "group", "groups")) with \(picked.count == 1 ? store.first(picked[0]) : "them")") } }
            return [offer, Part(id: "near", title: near.isEmpty ? "Type to add someone else" : "Add someone else?", rows: near, more: ("Start over", { Haptics.tick(); set([]) }))].compactMap { $0 }
        }
        let all = Set(everyone.map(\.userId))
        return [Part(id: "ready", title: "Suggested from your past splits", rows: readyAnswers(store.expenses, groups: groups, me: me, category: category) { all.contains($0) }.compactMap { a in
            switch a {
            case .group(let id, let why): return groups.first { $0.id == id }.map { choice($0, "\(whole($0)) · \(said(why))") }
            case .people(let ids, let why):
                return Choice(id: "with", title: names(ids), sub: "No group · \(said(why))", face: ids.count == 1 ? .one(ids[0], store.name(ids[0]), nil) : .many(ids.map { ($0, store.name($0)) })) { finish(ids) }
            case .personal: return personal ? alone() : nil
            }
        })]
    }
    private func said(_ why: Why) -> String {
        func day(_ iso: String) -> String { let l = Day.label(Day.instant(iso)); return l == "Today" || l == "Yesterday" ? l.lowercased() : l }
        return switch why { case .last(let at), .before(let at): "last used \(day(at))"; case .people(let what, let at): "\(what), \(day(at))"; case .usual(let c): "you add \(c.label.lowercased()) here"; case .personal: "Only you see it" }
    }
    private var typing: [Part] {
        let all = everyone, found = findAnswers(q, people: all, groups: groups, me: me), known = Set(all.map(\.userId)), called = Set(all.map { $0.displayName.lowercased() }), digits = q.filter(\.isNumber)
        func hit(_ c: ContactPick) -> Bool { c.name.localizedStandardContains(q) || c.contact.localizedStandardContains(q) || (digits.count > 2 && c.number.contains(digits)) }
        let on = (store.contacts?.onSplitEco ?? []).filter { !known.contains($0.userId ?? "") && hit($0) }.prefix(5), others = (store.contacts?.others ?? []).filter { !called.contains($0.name.lowercased()) && hit($0) }.prefix(5)
        var top: [Choice] = []
        if found.people.count > 1, found.of.count == found.people.count {
            let ids = picked + found.of.filter { !picked.contains($0) }
            top.append(Choice(id: "both", title: names(found.of), sub: "No group", face: .many(found.people.map { ($0.userId, $0.displayName) })) { finish(ids) })
        }
        top += found.people.map { choice($0, found.of.isEmpty ? within($0.userId) : nil) } + found.groups.map { choice($0, whole($0)) }
        top += on.map { c in Choice(id: "c\(c.id)", title: c.name, sub: c.contact == c.name ? "On SplitEco, in your contacts" : "On SplitEco, \(c.contact) in your contacts", ticked: false, face: .one(c.id, c.name, c.avatarUrl)) { meet(c, row: "c\(c.id)") } }
        var rest = others.map { c in Choice(id: "o\(c.id)", title: c.name, sub: "Your contacts · \(c.number)", face: .one(c.name, c.name, nil)) { meet(c, row: "o\(c.id)") } }
        let name = q
        if !(all.map(\.displayName) + on.map(\.name)).contains(where: { $0.localizedCaseInsensitiveCompare(name) == .orderedSame }) {
            rest.append(Choice(id: "new", title: "Add \u{201c}\(name)\u{201d}", sub: "Someone new, added by name", face: .symbol("person.badge.plus")) { meet(ContactPick(name: name, contact: name, number: ""), row: "new") })
        }
        return [Part(id: "top", rows: top), found.of.isEmpty ? nil : shared(picked + found.of.filter { !picked.contains($0) }, most: 3, skip: found.groups), Part(id: "rest", rows: rest)].compactMap { $0 }
    }
}

/// Things side by side, wrapping onto new lines.
nonisolated struct Wrap: Layout {
    var gap: CGFloat = 6
    private func place(_ width: CGFloat, _ views: Subviews) -> (points: [CGPoint], size: CGSize) {
        var points: [CGPoint] = [], x: CGFloat = 0, y: CGFloat = 0, line: CGFloat = 0, widest: CGFloat = 0
        for v in views {
            let s = v.sizeThatFits(.unspecified)
            if x > 0, x + s.width > width { x = 0; y += line; line = 0 }
            points.append(CGPoint(x: x, y: y)); x += s.width + gap; line = max(line, s.height); widest = max(widest, x - gap)
        }
        return (points, CGSize(width: widest, height: y + line))
    }
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { place(proposal.width ?? .infinity, subviews).size }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (v, p) in zip(subviews, place(b.width, subviews).points) { v.place(at: CGPoint(x: b.minX + p.x, y: b.minY + p.y), proposal: .unspecified) }
    }
}
