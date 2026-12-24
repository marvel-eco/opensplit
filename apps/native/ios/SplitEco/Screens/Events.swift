import SwiftUI

private nonisolated struct Many: Decodable, Sendable { var events: [GroupEvent] }
private nonisolated struct One: Decodable, Sendable { var event: GroupEvent }

/// A group's events: a party, or a day of a trip. An event is a label on the group's expenses; balances stay with the group.
struct EventsPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var group: String
    @State private var events: [GroupEvent]?
    @State private var failed = false
    @State private var adding = false

    var body: some View {
        List {
            if let events {
                let today = Day.iso(.now)
                if events.isEmpty { EmptyNote(title: "Track a party or a trip day", note: "Make an event, then add expenses to it. You'll see what it cost and who paid. Balances stay with the group.", action: "New event") { adding = true }.plainRow() }
                part("Now and next", events.filter { !$0.isPast(today) })
                part("Past", events.filter { $0.isPast(today) })
            } else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } }.plainRow() }
            else { Skeleton(home: false).plainRow() }
        }
        .listStyle(.plain).mainPage()
        .navigationTitle("Events").navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("New event", systemImage: "plus") { adding = true } }
        .sheet(isPresented: $adding) { EventForm(group: group) { e in Task { await load() }; nav.push(.event(e.id, group: group), from: "events") }.sheetCorners() }
        .task(id: store.savedAt) { await load() }
        .onAppear { if events != nil { Task { await load() } } }
    }
    @ViewBuilder private func part(_ title: String, _ list: [GroupEvent]) -> some View {
        if !list.isEmpty {
            Section { ForEach(list) { e in RouteLink(place: .event(e.id, group: group), from: "events") { row(e) }.plainRow() } }
                header: { ListHeading(title).padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()).background(Color.page) }
        }
    }
    private func row(_ e: GroupEvent) -> some View {
        let tagged = store.expenses.filter { $0.eventId == e.id }, t = EventTotals(tagged, me: store.myId), n = max(e.expenseCount, tagged.count)
        return HStack(spacing: 12) {
            EventIcon(emoji: e.emoji, size: 48)
            Ends {
                VStack(alignment: .leading, spacing: 2) {
                    Text(e.name).foregroundStyle(Color.ink)
                    Text("\(e.days) · \(n == 0 ? "no expenses yet" : n == 1 ? "1 expense" : "\(n) expenses")").font(.footnote).foregroundStyle(Color.muted)
                }
            } tail: { if let c = t.currency { Text(t.total.moneyShort(c)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.ink) } }
        }
        .padding(.vertical, 9).accessibilityElement(children: .combine)
    }
    private func load() async {
        do { let r: Many = try await store.api.get("/splits/groups/\(group)/events"); withAnimation(Motion.page) { events = r.events } }
        catch is CancellationError {} catch { failed = events == nil }
    }
}

struct EventIcon: View {
    var emoji: String
    var size: CGFloat
    var body: some View { Text(emoji).font(.system(size: size * 0.5)).frame(width: size, height: size).background(Color.card, in: .rect(cornerRadius: size * 0.3, style: .continuous)).accessibilityHidden(true) }
}

struct EventPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    var id: String
    var group: String
    @State private var event: GroupEvent?
    @State private var missing = false
    @State private var failed = false
    @State private var editing = false
    @State private var deleting = false

    var body: some View {
        List {
            if let e = event { page(e) }
            else if missing { EmptyNote(title: "This event isn't here any more", note: "Someone may have deleted it. Its expenses are still in the group.").plainRow() }
            else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } }.plainRow() }
            else { Skeleton(home: false).plainRow() }
        }
        .listStyle(.plain).mainPage()
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if event != nil {
                Menu("More", systemImage: "ellipsis") {
                    Button("Edit event", systemImage: "pencil") { editing = true }
                    Button("Delete event", systemImage: "trash", role: .destructive) { deleting = true }
                }
                .confirmationDialog("Delete “\(event?.name ?? "")”?", isPresented: $deleting, titleVisibility: .visible) {
                    Button("Delete event", role: .destructive, action: delete)
                } message: { Text("Its expenses stay in the group.") }
            }
        }
        .sheet(isPresented: $editing) { EventForm(group: group, event: event) { event = $0 }.sheetCorners() }
        .task(id: store.savedAt) { await load() }
    }
    @ViewBuilder private func page(_ e: GroupEvent) -> some View {
        let list = store.expenses.filter { $0.eventId == id }, t = EventTotals(list, me: store.myId), cur = t.currency ?? store.group(group)?.defaultCurrency ?? Currency.preferred, me = t.person(store.myId)
        PageHead(name: e.name) { EventIcon(emoji: e.emoji, size: 68) } line: { Text(e.days).foregroundStyle(Color.muted) }.plainRow()
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 0) { figure("Total", t.total, cur); figure("Your share", me.share, cur); figure("You paid", me.paid, cur) }
                .padding(.vertical, 14).background(Color.card, in: .rect(cornerRadius: 18, style: .continuous))
            if t.mixed { Text("These add up \(cur) expenses only.").font(.footnote).foregroundStyle(Color.muted) }
        }
        .padding(.bottom, 10).plainRow()
        if !t.people.isEmpty {
            Section {
                ForEach(t.people, id: \.id) { p in
                    HStack(spacing: 12) {
                        Avatar(id: p.id, name: store.name(p.id), size: 42)
                        Ends {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(p.id == store.myId ? "You" : store.name(p.id)).foregroundStyle(Color.ink)
                                Text("Paid \(p.paid.moneyShort(cur)), share \(p.share.moneyShort(cur))").font(.footnote).monospacedDigit().foregroundStyle(Color.muted)
                            }
                        } tail: { Text(p.net == 0 ? "even" : (p.net > 0 ? "+" : "−") + abs(p.net).moneyShort(cur)).fontWeight(.semibold).monospacedDigit().foregroundStyle(p.net == 0 ? Color.muted : Color.money(p.net)) }
                    }
                    .padding(.vertical, 8).accessibilityElement(children: .combine).plainRow()
                }
            } header: { ListHeading("By person").padding(.horizontal, 20).padding(.vertical, 6).listRowInsets(EdgeInsets()).background(Color.page) }
        }
        if list.isEmpty { EmptyNote(title: "No expenses yet", note: "Add one here, or pick this event when you add or edit an expense.").plainRow() }
        else { Feed(expenses: list, from: "event") }
    }
    private func figure(_ label: String, _ cents: Int, _ cur: String) -> some View {
        VStack(spacing: 2) { Text(cents.moneyShort(cur)).font(.headline).monospacedDigit().foregroundStyle(Color.ink).minimumScaleFactor(0.6).lineLimit(1); Text(label).font(.footnote).foregroundStyle(Color.muted) }
            .frame(maxWidth: .infinity).accessibilityElement(children: .combine)
    }
    private func load() async {
        do {
            let r: Many = try await store.api.get("/splits/groups/\(group)/events")
            let found = r.events.first { $0.id == id }
            withAnimation(Motion.page) { event = found; missing = found == nil }
        } catch is CancellationError {} catch { failed = event == nil }
    }
    private func delete() {
        Task {
            do { try await store.api.delete("/splits/events/\(id)"); Haptics.success(); dismiss(); store.say("Event deleted"); await store.refresh() } catch { store.say(error) }
        }
    }
}

/// New event, or changes to one.
struct EventForm: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var group: String
    var event: GroupEvent?
    var saved: (GroupEvent) -> Void
    @State private var name: String
    @State private var emoji: String
    @State private var start: Date
    @State private var end: Date
    @State private var ends: Bool
    @State private var busy = false
    @FocusState private var focus: Bool

    init(group: String, event: GroupEvent? = nil, saved: @escaping (GroupEvent) -> Void) {
        self.group = group; self.event = event; self.saved = saved
        let s = event.map { Day.date($0.startDate) } ?? .now
        _name = State(initialValue: event?.name ?? ""); _emoji = State(initialValue: event?.emoji ?? GroupEvent.icons[0])
        _start = State(initialValue: s); _end = State(initialValue: event?.endDate.map(Day.date) ?? s); _ends = State(initialValue: event?.endDate != nil)
    }
    private nonisolated struct Fields: Encodable, Sendable {
        var name: String, emoji: String, startDate: String, endDate: String?
        enum CodingKeys: String, CodingKey { case name, emoji, startDate, endDate }
        // A null end date is what takes one away.
        func encode(to encoder: Encoder) throws { var c = encoder.container(keyedBy: CodingKeys.self); try c.encode(name, forKey: .name); try c.encode(emoji, forKey: .emoji); try c.encode(startDate, forKey: .startDate); try c.encode(endDate, forKey: .endDate) }
    }
    var body: some View {
        NavigationStack {
            Form {
                Group {
                    Section { TextField("Name the event", text: $name).focused($focus).submitLabel(.done).textInputAutocapitalization(.sentences) }
                    Section("Picture") {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 46), spacing: 6)], spacing: 6) {
                            ForEach(GroupEvent.icons + (GroupEvent.icons.contains(emoji) ? [] : [emoji]), id: \.self) { e in
                                Button { Haptics.tick(); withAnimation(Motion.snap) { emoji = e } } label: {
                                    Text(e).font(.title2).frame(maxWidth: .infinity, minHeight: 46).background(emoji == e ? Color.action.opacity(0.16) : .clear, in: .rect(cornerRadius: 12))
                                        .overlay { RoundedRectangle(cornerRadius: 12).stroke(emoji == e ? Color.action : .clear, lineWidth: 2) }
                                }
                                .buttonStyle(.row).accessibilityAddTraits(emoji == e ? .isSelected : [])
                            }
                        }
                    }
                    Section {
                        DatePicker("Starts", selection: $start, displayedComponents: .date)
                        Toggle("More than one day", isOn: $ends.animation(Motion.page)).tint(.toggle)
                        if ends { DatePicker("Ends", selection: $end, in: start..., displayedComponents: .date) }
                    }
                }
                .listRowBackground(Color.cell)
            }
            .scrollContentBackground(.hidden).background(Color.grouped)
            .navigationTitle(event == nil ? "New event" : "Edit event").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).fontWeight(.semibold).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
            .onChange(of: start) { if end < start { end = start } }
            .onChange(of: ends) { if ends, Day.iso(end) <= Day.iso(start) { end = Calendar.current.date(byAdding: .day, value: 1, to: start) ?? start } }
        }
        .overlay { ToastView() }
        .onAppear { if event == nil { focus = true } }
    }
    private func save() {
        busy = true
        Task {
            defer { busy = false }
            do {
                let b = Fields(name: name.trimmingCharacters(in: .whitespaces), emoji: emoji, startDate: Day.iso(start), endDate: ends && Day.iso(end) > Day.iso(start) ? Day.iso(end) : nil)
                let r: One = if let event { try await store.api.send("PATCH", "/splits/events/\(event.id)", body: b) } else { try await store.api.send("POST", "/splits/groups/\(group)/events", body: b) }
                Haptics.success(); dismiss(); saved(r.event)
            } catch { Haptics.error(); store.say(error) }
        }
    }
}
