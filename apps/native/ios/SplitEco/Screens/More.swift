import SwiftUI

struct ActivityFeed: View {
    @Environment(Store.self) private var store
    var body: some View {
        List {
            Gate(empty: store.activity.isEmpty) {
                ForEach(days, id: \.0) { day, items in
                    Section { ForEach(items) { ActivityLink(item: $0, from: "feed").plainRow() } } header: {
                        ListHeading(day).padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()).background(Color.page)
                    }
                }
            }
        }
        .listStyle(.plain).mainPage().navigationTitle("Activity")
    }
    private var days: [(String, [ActivityItem])] {
        var out: [(String, [ActivityItem])] = []
        for i in store.activity {
            let d = Day.heading(Day.instant(i.createdAt))
            if out.last?.0 == d { out[out.count - 1].1.append(i) } else { out.append((d, [i])) }
        }
        return out
    }
}

struct ActivityLink: View {
    var item: ActivityItem
    var from: String
    var body: some View {
        if let id = item.expenseId { RouteLink(place: .expense(id), from: from + item.id) { ActivityRow(item: item) } }
        else if let g = item.groupId { RouteLink(place: .group(g), from: from + item.id) { ActivityRow(item: item) } }
        else { ActivityRow(item: item) }
    }
}

struct SearchPage: View {
    @Environment(Store.self) private var store
    @State private var text = ""
    @State private var on = true
    var body: some View {
        let q = text.trimmingCharacters(in: .whitespaces)
        func hit(_ s: String) -> Bool { q.isEmpty || s.localizedStandardContains(q) }
        let people = store.people.filter { hit($0.displayName) }, groups = store.sharedGroups.filter { hit($0.name) }, expenses = q.isEmpty ? [] : store.expenses.filter { hit($0.description) }
        return List {
            if !people.isEmpty {
                Section { ForEach(people) { f in RouteLink(place: .person(f.userId), from: "search") { row(f.displayName, nil) { Avatar(id: f.userId, name: f.displayName, url: f.avatarUrl, size: 40) } }.plainRow() } } header: { head("Friends") }
            }
            if !groups.isEmpty {
                Section { ForEach(groups) { g in RouteLink(place: .group(g.id), from: "search") { row(g.name, nil) { GroupTile(type: g.type, size: 40) } }.plainRow() } } header: { head("Groups") }
            }
            if !expenses.isEmpty {
                Section { ForEach(expenses) { e in RouteLink(place: .expense(e.id), from: "search") { row(e.description, store.group(e.groupId)?.name, e.amountCents.moneyShort(e.currency)) { CategoryDisc(category: e.category) } }.plainRow() } } header: { head("Expenses") }
            }
            if people.isEmpty, groups.isEmpty, expenses.isEmpty { EmptyNote(title: "No matches", note: "Try a name, a group or what it was for.").plainRow() }
        }
        .listStyle(.plain).mainPage(pulls: false)
        .searchable(text: $text, isPresented: $on, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search friends, groups, expenses")
        .navigationTitle("Search").navigationBarTitleDisplayMode(.inline)
    }
    private func head(_ t: String) -> some View { ListHeading(t).padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()).background(Color.page) }
    private func row(_ a: String, _ b: String?, _ c: String? = nil, @ViewBuilder icon: () -> some View) -> some View {
        HStack(spacing: 12) {
            icon()
            VStack(alignment: .leading, spacing: 1) { Text(a).foregroundStyle(Color.ink).lineLimit(1); if let b { Text(b).font(.footnote).foregroundStyle(Color.muted).lineLimit(1) } }
            Spacer(minLength: 8)
            if let c { Text(c).monospacedDigit().foregroundStyle(Color.ink) }
        }
        .padding(.vertical, 8).accessibilityElement(children: .combine)
    }
}

struct NotificationsPage: View {
    @Environment(Store.self) private var store
    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(store.notifications) { n in
                    if let e = n.expenseId, n.type != "expense_deleted" { RouteLink(place: .expense(e), from: n.id) { row(n) } }
                    // They say they've paid, and nothing is recorded yet: the answer is on their page.
                    else if n.type == "payment_recorded", n.groupId == nil, let p = n.actorUserId, store.people.contains(where: { $0.userId == p }) { RouteLink(place: .person(p), from: n.id) { row(n) } }
                    else if let g = n.groupId, store.group(g) != nil { RouteLink(place: .group(g), from: n.id) { row(n) } }
                    else { row(n) }
                }
                if store.notifications.isEmpty { EmptyNote(title: "Nothing new", note: "You'll hear when someone adds an expense with you in it, pays you or comments.") }
            }
            .padding(.horizontal, 20)
        }
        .mainPage()
        .navigationTitle("Notifications").navigationBarTitleDisplayMode(.inline)
        .onDisappear { Task { await store.markRead() } }
    }
    private func row(_ n: AppNotification) -> some View {
        HStack(spacing: 12) {
            Avatar(id: n.actorUserId ?? "", name: n.actorName ?? "", size: 42)
            VStack(alignment: .leading, spacing: 2) {
                Text(n.title.tidyAmounts).font(.body.weight(n.readAt == nil ? .semibold : .regular)).foregroundStyle(Color.ink)
                Text("\(n.body.tidyAmounts) · \(Day.label(Day.instant(n.createdAt)))").font(.subheadline).foregroundStyle(Color.muted)
            }
            Spacer(minLength: 0)
            if n.readAt == nil, store.unread > 0 { Circle().fill(Color.ink).frame(width: 8, height: 8).accessibilityLabel("Unread") }
        }
        .multilineTextAlignment(.leading).padding(.vertical, 10)
    }
}
