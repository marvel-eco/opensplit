import SwiftUI

/// One screen, no steps: type an amount, say what it was, save.
struct AddExpense: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss

    private let editing: Expense?
    private let copying: Expense?
    private let bill: Bill?
    private let startGroup: String?
    private let startPerson: String?
    /// Opened again from the outbox, which holds it until this one is saved.
    private var unsent: Sending?
    /// The event Add was opened from.
    private var startEvent: String?

    @State private var group: String?
    /// Split with these people and no group.
    @State private var others: [String] = []
    /// It starts where the split before it went.
    @State private var same = false
    /// The scan asked to be split by its items.
    @State private var itemised = false
    @State private var amount = ""
    /// ÷ × − + are out only when asked for.
    @State private var sums = false
    @State private var currency = Currency.preferred
    @State private var title = ""
    @State private var category = Category.general
    @State private var pickedCategory = false
    @State private var division = Division()
    @State private var payer = ""
    @State private var day = Date.now
    @State private var notes = ""
    @State private var event: GroupEvent?
    @State private var events: [GroupEvent] = []
    @State private var repeats: String?
    @State private var receipt: String?
    @State private var sheet: Sheet?
    @State private var scanning = false
    /// What was scanned, kept as a bill once the expense is saved.
    @State private var shot: (scan: Scan, photo: Data)?
    @State private var saving = false
    @State private var shake = 0
    @State private var nudge = 0
    @State private var key = UUID().uuidString
    @State private var ready = false
    /// The bill it was scanned from, kept on the server already.
    @State private var billId: String?
    /// An open split the server never got; closing the sheet leaves it in the outbox.
    @State private var failed: Sending?
    @FocusState private var typing: Bool

    enum Sheet: String, Identifiable { case split, notes, day, event, who; var id: String { rawValue } }

    init(group: String? = nil, person: String? = nil, event: String? = nil) { startGroup = group; startPerson = person; startEvent = event; editing = nil; copying = nil; bill = nil }
    init(bill: Bill) { self.bill = bill; startGroup = nil; startPerson = nil; editing = nil; copying = nil }
    init(editing: Expense) { self.editing = editing; copying = nil; bill = nil; startGroup = editing.groupId; startPerson = nil }
    init(again: Expense) { editing = nil; copying = again; bill = nil; startGroup = again.groupId; startPerson = nil }

    init(unsent i: Sending, server: Expense?) {
        unsent = i; editing = i.change ? server ?? i.row : nil; copying = nil; bill = nil; startGroup = nil; startPerson = nil
    }

    private var cents: Int { Amount.cents(amount) }
    private var problem: String? { cents > 0 ? division.problem(total: cents, currency: currency) : nil }
    private var solo: Bool { group == nil ? others.isEmpty : group == store.personal?.id }

    var body: some View {
        NavigationStack {
            GeometryReader { g in
                VStack(spacing: 0) {
                    ScrollView {
                        VStack(spacing: 0) {
                            whoBox.padding(.top, 4)
                            amountView.padding(.top, 8)
                            line.padding(.horizontal, 20)
                            named.padding(.horizontal, 20).padding(.top, 14)
                            who.padding(.top, 10)
                        }
                        .frame(maxWidth: .infinity)
                    }
                    .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
                    if !typing {
                        VStack(spacing: 0) {
                            chips.dynamicTypeSize(...DynamicTypeSize.xxLarge).padding(.bottom, 8)
                            Keypad(height: min(50, max(40, g.size.height * 0.07)), sums: sums, press: press).padding(.horizontal, 16)
                        }
                        .transition(.asymmetric(insertion: .opacity.animation(Motion.fade.delay(0.12)), removal: .opacity.animation(.easeOut(duration: 0.08))))
                    }
                    Button(action: { save() }) { Text(saving ? "Saving…" : editing == nil ? place.save : "Save changes").lineLimit(1).minimumScaleFactor(0.7) }
                        .buttonStyle(.main).disabled(saving)
                        .modifier(Shake(times: CGFloat(shake)))
                        .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 8)
                }
                .animation(Motion.page, value: typing)
            }
            .background(Color.sheet)
            // The amount, the name and the keypad all have to be in view at once.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            .navigationTitle(editing == nil ? "Add expense" : "Edit expense").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } }
                ToolbarItem(placement: .primaryAction) { Button("Scan a receipt", systemImage: "camera") { typing = false; scanning = true } }
            }
        }
        .onAppear(perform: start)
        .onDisappear { if let failed { store.send(failed) } }
        .onChange(of: title) { if !pickedCategory, let c = guessCategory(title), c != category { withAnimation(Motion.menu) { category = c } } }
        .task(id: group) { await loadEvents() }
        .task(id: store.shared != nil) {
            guard store.shared != nil, !scanning else { return }
            typing = false; sheet = nil
            try? await Task.sleep(for: .milliseconds(500))
            if !Task.isCancelled { scanning = true }
        }
        .sheet(item: $sheet) { s in
            switch s {
            case .split:
                SplitSheet(division: $division, total: cents, currency: currency, canStayOpen: !solo && cents > 0,
                    scan: { sheet = nil; later { scanning = true } }, keepOpen: { sheet = nil; later { save(open: true) } }, fill: { amount = Amount.text($0) })
                    .presentationDragIndicator(.visible).sheetCorners()
            case .notes: noteSheet.presentationDetents([.medium]).sheetCorners()
            case .who: whoSheet.sheetCorners()
            case .event: if let g = group { EventForm(group: g) { e in events.append(e); event = e }.sheetCorners() }
            case .day:
                NavigationStack {
                    DatePicker("Date", selection: $day, displayedComponents: .date).datePickerStyle(.graphical).padding(.horizontal, 16).frame(maxHeight: .infinity, alignment: .top)
                        .background(Color.sheet).navigationTitle("Date").navigationBarTitleDisplayMode(.inline)
                        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { sheet = nil } } }
                }
                .presentationDetents([.medium, .large]).sheetCorners()
            }
        }
        .fullScreenCover(isPresented: $scanning) { Scanner { scan, items, photo in scanning = false; shot = (scan, photo); use(scan, items: items) } }
    }
    private func later(_ f: @escaping () -> Void) { Task { try? await Task.sleep(for: .milliseconds(420)); f() } }

    // MARK: Pieces

    private var place: Destination {
        let g = store.group(group)
        let out = g != nil && division.mode == .equal ? division.people.filter { !division.included.contains($0) }.map { $0 == store.myId ? "you" : store.name($0) } : []
        return Destination(group: g.map { ($0.name, solo, $0.members.count) }, out: out, people: others.map(store.name), same: same)
    }
    /// Where it goes, always in view: the box opens the sheet, the line says who sees it. A plain button, because a menu's label could keep showing an earlier choice.
    private var whoBox: some View {
        let to = place
        return Button { typing = false; sheet = .who } label: {
            VStack(spacing: 2) {
                HStack(spacing: 8) {
                    if solo { Image(systemName: "person.fill").font(.subheadline) }
                    else if let g = store.group(group) { GroupTile(type: g.type, size: 22) }
                    else { HStack(spacing: -6) { ForEach(others.prefix(3), id: \.self) { Avatar(id: $0, name: store.name($0), size: 22) } } }
                    Text(to.box).lineLimit(1)
                    Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(Color.muted)
                }
                .font(.body.weight(.semibold)).foregroundStyle(Color.ink).modifier(Pill())
                Text(to.line).font(.footnote).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.8)
            }
            .padding(.horizontal, 20)
        }
        .buttonStyle(.row).accessibilityLabel("Who\u{2019}s in this: \(to.box), \(to.line)")
    }
    private var whoSheet: some View {
        // An expense stays in the space it was added in, and one in a group can only move to another group.
        let e = editing
        return WhoSheet(group: group, picked: others, category: category, groups: store.sharedGroups.filter { g in e.map { e in e.orgId == nil || g.orgId == e.orgId || g.id == e.groupId } ?? true }, people: e?.groupId == nil,
            personal: e.map { $0.groupId == store.personal?.id || !store.homes(for: $0).isEmpty } ?? true,
            use: { g in same = false; if g.id != group { withAnimation(Motion.snap) { choose(group: g.id) } } },
            done: { ids in same = false; withAnimation(Motion.snap) { if ids.isEmpty { if !solo { choosePersonal() } } else if group != nil || ids != others { choose(people: ids) } } })
    }

    private var amountView: some View {
        let size: CGFloat = amount.count > 9 ? 32 : amount.count > 6 ? 46 : 62
        return HStack(alignment: .firstTextBaseline, spacing: 2) {
            Menu {
                Picker("Currency", selection: Binding { currency } set: { currency = $0; Haptics.tick() }) { ForEach(Currency.all, id: \.self) { Text("\($0)  \(Currency.symbol($0))").tag($0) } }
            } label: { Text(Currency.symbol(currency)).font(.system(size: size * 0.55, weight: .semibold)).foregroundStyle(Color.muted).frame(minWidth: 44, minHeight: 44, alignment: .trailing) }
                .accessibilityLabel("Currency: \(currency)")
            Text(amount.isEmpty ? "0" : Amount.pretty(amount))
                .font(.system(size: size, weight: .bold)).monospacedDigit().foregroundStyle(amount.isEmpty ? Color.strong : .ink)
                .lineLimit(1).minimumScaleFactor(0.4).contentTransition(.numericText(value: Double(cents)))
        }
        .padding(.leading, 40).padding(.trailing, 64).frame(maxWidth: .infinity).frame(height: 76)
        .modifier(Nudge(times: CGFloat(nudge)))
        .contentShape(.rect).onTapGesture { typing = false }
        .overlay(alignment: .trailing) { sumsButton.padding(.trailing, 16) }
    }

    /// Closing it keeps the sum that was typed.
    private var sumsButton: some View {
        let on = sums && !typing
        return Button { Haptics.tick(); withAnimation(Motion.snap) { sums = !on }; typing = false } label: {
            Image(systemName: "plus.forwardslash.minus").font(.system(size: 15, weight: .semibold)).foregroundStyle(on ? Color.sheet : .ink)
                .frame(width: 36, height: 36).background(on ? Color.ink : .raised, in: .circle)
                .frame(width: 44, height: 44).contentShape(.rect)
        }
        .buttonStyle(.row).accessibilityLabel(on ? "Hide plus and minus" : "Show plus and minus")
    }

    private var line: some View {
        let mine = (payer == store.myId ? cents : 0) - (division.parts(of: cents)[store.myId] ?? 0)
        let sum = Amount.isSum(amount) && cents > 0 ? "= \(cents.moneyExact(currency))" : ""
        let dot = sum.isEmpty ? "" : " · "
        return Group {
            if cents == 0 { Text(sums ? "Type an amount or a sum" : "Type an amount") }
            else if solo { Text(sum.isEmpty ? " " : sum) }
            else if let problem { Text("\(sum)\(dot)\(Text(problem).foregroundStyle(Color.owe))") }
            else if mine == 0 { Text("\(sum)\(dot)No change for you") }
            else { Text("\(sum)\(dot)\(mine > 0 ? "You get back" : "You owe") \(Text(mine.moneyExact(currency)).bold().foregroundStyle(Color.money(mine)))") }
        }
        .font(.subheadline).monospacedDigit().foregroundStyle(Color.muted).multilineTextAlignment(.center).frame(minHeight: 22).contentTransition(.numericText())
    }

    private var named: some View {
        HStack(spacing: 10) {
            Menu {
                Picker("Category", selection: Binding { category } set: { v in pickedCategory = true; Haptics.tick(); withAnimation(Motion.menu) { category = v } }) {
                    ForEach(Category.allCases, id: \.self) { Label($0.label, systemImage: $0.symbol).tag($0) }
                }
            } label: { CategoryDisc(category: category, size: 44) }.accessibilityLabel("Category: \(category.label)")
            TextField("What was it for?", text: $title).focused($typing).submitLabel(.done).foregroundStyle(Color.ink)
        }
        .padding(5).padding(.trailing, 12).background(Color.raised, in: .capsule)
    }

    @ViewBuilder private var who: some View {
        if !solo {
            HStack(spacing: 8) {
                Menu {
                    Picker("Paid by", selection: Binding { payer } set: { payer = $0; Haptics.tick() }) { ForEach(division.people, id: \.self) { Text($0 == store.myId ? "You" : store.name($0)).tag($0) } }
                } label: { pill("Paid by", payers != nil ? "\(payers!.count) people" : payer == store.myId ? "you" : store.first(payer)) }
                Button { typing = false; sheet = .split } label: { pill("Split", ["equally", "by amounts", "by percent", "by shares", "with extras", "by items"][SplitMode.allCases.firstIndex(of: division.mode)!]) }.buttonStyle(.row)
            }
            .lineLimit(1).minimumScaleFactor(0.8).padding(.horizontal, 16)
        }
    }
    private func pill(_ a: String, _ b: String) -> some View {
        HStack(spacing: 5) { Text("\(a) \(Text(b).fontWeight(.semibold))"); Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Color.muted) }
            .font(.subheadline).foregroundStyle(Color.ink).modifier(Pill())
    }

    private var chips: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 6) {
                Button { sheet = .day } label: { chip(Day.label(day), "calendar") }.buttonStyle(.row)
                if !solo, group != nil {
                    Menu {
                        Picker("Event", selection: Binding { event } set: { event = $0; Haptics.tick() }) {
                            Text("No event").tag(GroupEvent?.none)
                            ForEach(events) { Text("\($0.emoji) \($0.name)").tag(GroupEvent?.some($0)) }
                        }
                        Button("New event", systemImage: "plus") { sheet = .event }
                    } label: { chip(event.map { "\($0.emoji) \($0.name)" } ?? "Event", "party.popper", on: event != nil) }
                }
                if editing == nil {
                    Menu {
                        Picker("Repeat", selection: Binding { repeats } set: { repeats = $0; Haptics.tick() }) {
                            Text("Never").tag(String?.none)
                            ForEach(Cadence.all, id: \.0) { Text($0.1).tag(String?.some($0.0)) }
                        }
                    } label: { chip(repeats.map(Cadence.label) ?? "Repeat", "repeat", on: repeats != nil) }
                }
                Button { sheet = .notes } label: { chip(notes.isEmpty ? "Notes" : notes, "note.text", on: !notes.isEmpty) }.buttonStyle(.row)
            }
            .padding(.horizontal, 16)
        }
        .scrollIndicators(.hidden)
    }
    private func chip(_ text: String, _ symbol: String, on: Bool = false) -> some View {
        HStack(spacing: 5) { Image(systemName: symbol); Text(text).lineLimit(1) }.font(.footnote.weight(.medium)).frame(maxWidth: 150).fixedSize()
            .foregroundStyle(on ? Color.onAction : .ink).padding(.horizontal, 12).frame(minHeight: 36).background(on ? Color.action : .raised, in: .capsule).frame(minHeight: 44).contentShape(.rect)
    }

    private var noteSheet: some View {
        NavigationStack {
            TextField("Anything worth remembering", text: $notes, axis: .vertical).lineLimit(5...10).padding(16).background(Color.raised, in: .rect(cornerRadius: 18)).padding(20).frame(maxHeight: .infinity, alignment: .top)
                .background(Color.sheet).navigationTitle("Notes").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { sheet = nil } } }
        }
    }

    // MARK: Doing things

    private func press(_ k: String) {
        let next = Amount.press(k, on: amount)
        if next == amount { withAnimation(.linear(duration: 0.26)) { nudge += 1 } } else { Haptics.key(); withAnimation(Motion.snap) { amount = next } }
    }

    private func start() {
        guard !ready else { return }
        ready = true
        Haptics.warm()
        payer = store.myId
        var typed = unsent?.row
        typed?.draftState = unsent?.draft
        if let e = typed ?? editing ?? copying {
            group = e.groupId
            amount = Amount.text(e.amountCents); currency = e.currency; title = e.description; category = e.category; pickedCategory = true
            if e.groupId == nil { for p in e.shares.map(\.userId) + e.payers.map(\.userId) where p != store.myId && !others.contains(p) { others.append(p) } }
            division = Division(of: e, people: ordered(store.group(e.groupId)?.members.map(\.userId) ?? [store.myId] + others))
            if editing != nil || unsent != nil { day = Day.date(e.expenseDate); notes = e.notes ?? ""; payer = e.paidByUserId; receipt = e.receiptUrl }
            if let unsent {
                repeats = unsent.repeats; billId = unsent.bill
                if let scan = unsent.scan, let photo = store.outbox.picture(unsent.id) { shot = (scan, photo) }
            }
        } else if startGroup == "personal" { choosePersonal() }
        else {
            let at = startPlace(group: store.group(startGroup)?.id, person: startPerson, last: store.lastSplit.flatMap { $0.group == nil || store.group($0.group) != nil ? $0 : nil }, now: .now)
            if let g = at.group { choose(group: g) } else if !at.people.isEmpty { choose(people: at.people) } else { choosePersonal() }
            same = at.same
        }
        if let bill { use(bill.scan, items: bill.scan.receipt?.items.isEmpty == false) }
    }
    private func ordered(_ ids: [String]) -> [String] { ids.filter { $0 == store.myId } + ids.filter { $0 != store.myId } }
    private func choose(group id: String) {
        group = id; others = []; event = nil
        if amount.isEmpty {
            let mine = id == store.personal?.id
            currency = mine ? store.expenses.first { $0.groupId == id }?.currency ?? store.balances?.overallBalances.lead?.currency ?? Currency.preferred : store.group(id)?.defaultCurrency ?? currency
        }
        settle(on: store.group(id)?.members.map(\.userId) ?? [store.myId])
    }
    private func choose(people ids: [String]) { others = ids; group = nil; event = nil; settle(on: [store.myId] + ids) }
    private func settle(on people: [String]) {
        // A scanned receipt's lines stay when the group changes; everyone new starts in on each.
        let items = division.items, adjustments = division.adjustments, byItems = division.mode == .items || (itemised && division.people.count < 2)
        division = Division(people: ordered(people))
        if !items.isEmpty {
            division.items = items.map { var i = $0; i.shares = Dictionary(uniqueKeysWithValues: division.active.map { ($0, ItemShare()) }); return i }
            division.adjustments = adjustments
            if byItems, people.count > 1 { division.mode = .items }
        }
        if !people.contains(payer) { payer = store.myId }
    }
    /// Without a Personal yet, it is made when the expense is saved.
    private func choosePersonal() { if let p = store.personal { choose(group: p.id) } else { group = nil; others = []; event = nil; settle(on: [store.myId]) } }
    private func loadEvents() async {
        nonisolated struct R: Decodable, Sendable { var events: [GroupEvent] }
        events = []
        guard let group, !solo, let r: R = try? await store.api.get("/splits/groups/\(group)/events") else { return }
        events = r.events
        if let id = unsent?.body.eventId ?? editing?.eventId ?? startEvent { event = r.events.first { $0.id == id } }
    }

    private func use(_ scan: Scan, items: Bool) {
        guard let r = scan.receipt else {
            if let o = scan.odometer?.reading { notes = [notes, "Odometer \(Int(o)) \(scan.odometer?.unit ?? "km")"].filter { !$0.isEmpty }.joined(separator: "\n"); category = .transport; pickedCategory = true }
            return
        }
        if let t = r.totalCents { amount = Amount.text(t) }
        if let m = r.merchant { title = m }
        if let c = r.currency, Currency.all.contains(c) { currency = c }
        if let c = r.category { category = c; pickedCategory = true }
        if let d = r.date { day = Day.date(d) }
        division.items = r.items.map { i in
            // Everyone starts in on every line; tap a face to take someone out.
            BillItem(name: i.name, qtyText: Division.plain(i.quantity), unitText: i.unitCents.map(Amount.text) ?? "", totalText: Amount.text(i.totalCents), shares: Dictionary(uniqueKeysWithValues: division.active.map { ($0, ItemShare()) }))
        }
        division.adjustments = [("tax", r.taxLabel ?? "Tax", r.taxCents), ("service", "Service", r.serviceCents), ("service", "Tip", r.tipCents), ("discount", "Discount", r.discountCents)]
            .compactMap { k, l, c in c.flatMap { $0 == 0 ? nil : BillAdjustment(kind: k, label: l, valueText: Amount.text(abs($0))) } }
        itemised = items
        if items, !solo { division.mode = .items; later { sheet = .split } }
    }

    /// The payers of an expense several people paid for, kept as they are and scaled if the amount changes.
    private var payers: [Payer]? {
        guard let e = editing, e.payers.count > 1, payer == e.paidByUserId else { return nil }
        return zip(e.payers, allocate(cents, e.payers.map { Double($0.paidCents) })).map { Payer(userId: $0.userId, paidCents: $1) }
    }

    private func refuse(_ why: String) {
        Haptics.error()
        withAnimation(.linear(duration: Motion.still ? 0 : 0.38)) { shake += 1 }
        store.say(why)
    }

    private func save(open: Bool = false) {
        guard !saving else { return }
        guard cents > 0 else { return refuse("Type an amount first") }
        if !open, let problem { return refuse(problem) }
        typing = false; saving = true
        let name = title.trimmingCharacters(in: .whitespaces), note = notes.trimmingCharacters(in: .whitespacesAndNewlines)
        var people = division.inputs(total: cents)
        if open, division.mode == .items { let p = division.parts(of: cents); people = division.active.map { ParticipantInput(userId: $0, exactCents: p[$0] ?? 0) } }
        let moved = editing != nil && editing?.groupId != group
        let body = ExpenseBody(groupId: group, description: name.isEmpty ? category.label : name, category: category, currency: currency, amountCents: cents,
            splitMethod: division.mode.method, paidByUserId: payer, payers: payers, participants: people, expenseDate: Day.iso(day), notes: note.isEmpty ? nil : note,
            eventId: event?.id, receiptUrl: receipt, status: open ? "open" : "finalized", draftState: open ? division.draft : nil, omitGroup: editing != nil && !moved)
        let parts = division.parts(of: cents), paid = body.payers ?? [Payer(userId: payer, paidCents: cents)]
        let row = Expense(id: editing?.id ?? newExpenseId(), groupId: group, description: body.description, category: category, currency: currency, amountCents: cents, splitMethod: body.splitMethod,
            paidByUserId: paid.max { $0.paidCents < $1.paidCents }!.userId, expenseDate: body.expenseDate, notes: body.notes, status: body.status, createdBy: editing?.createdBy ?? store.myId, createdAt: editing?.createdAt ?? Store.stamp(),
            payers: paid, shares: people.map { Share(userId: $0.userId, owedCents: parts[$0.userId] ?? 0) }, commentCount: editing?.commentCount, eventId: body.eventId, recurringRuleId: editing?.recurringRuleId, receiptUrl: receipt,
            draftState: body.draftState, orgId: editing?.orgId ?? (store.group(group) ?? store.personal)?.orgId)
        var item = Sending(id: editing == nil ? row.id : "\(row.id)~\(key.prefix(8))", user: store.myId, body: body, row: row, key: key, at: .now, change: editing != nil, moved: moved, draft: division.draft,
            bill: bill?.id ?? billId, scan: shot?.scan, repeats: repeats)
        item.body.omitGroup = false
        guard open else {
            // The sheet goes now; the outbox sends it. What was opened again from there gives way to this one.
            if let unsent { store.outbox.discard(unsent.id) }
            store.send(item, photo: shot?.photo)
            failed = nil
            if editing == nil { store.lastSplit = LastSplit(at: .now, group: row.groupId, people: row.groupId == nil ? row.others(than: store.myId) : []) }
            Task { await land(row) }
            return
        }
        // An open split waits for the server, because others join it.
        Task {
            do {
                let e = try await store.save(body, editing: editing?.id, key: key)
                if let unsent { store.outbox.discard(unsent.id) }
                failed = nil
                if editing == nil { store.lastSplit = LastSplit(at: .now, group: e.groupId, people: e.groupId == nil ? e.others(than: store.myId) : []) }
                Haptics.success()
                store.say("\(e.description) saved")
                await land(e)
                if let repeats { do { try await store.repeatExpense(body, first: e, cadence: repeats, key: key) } catch { store.say("\(e.description) was added, but repeating it could not be set up.") } }
                do {
                    if let kept = bill?.id ?? billId { try await store.link(bill: kept, to: e.id) } else if let shot { try await store.link(bill: store.keepBill(shot.scan, photo: shot.photo), to: e.id) }
                } catch { store.say("\(e.description) saved, but its receipt photo wasn't") }
                store.refreshSoon()
            } catch {
                saving = false
                let status = (error as? APIError)?.status ?? 0
                // The same key means a retry can't add it twice, but a changed form is a new request.
                if status >= 400 { key = UUID().uuidString } else if editing == nil { failed = item }
                refuse(status == 0 ? "Not saved. You're offline" : (error as? APIError)?.message ?? "Something went wrong. Try again.")
            }
        }
    }
    /// The page that lists it comes up behind the sheet, which then folds into its row.
    private func land(_ e: Expense) async {
        store.fresh = e.id
        nav.show(e, personal: store.personal?.id, me: store.myId)
        // One beat for the list to have the new row.
        try? await Task.sleep(for: .milliseconds(60))
        dismiss()
        let store = store
        Task {
            try? await Task.sleep(for: .milliseconds(1300))
            withAnimation(.easeOut(duration: 0.5)) { if store.fresh == e.id { store.fresh = nil } }
        }
    }
}

nonisolated enum Cadence {
    static let all = [("weekly", "Weekly"), ("biweekly", "Every 2 weeks"), ("monthly", "Monthly"), ("yearly", "Yearly")]
    static func label(_ id: String) -> String { all.first { $0.0 == id }?.1 ?? id.capitalized }
    static func next(after d: Date, _ id: String) -> Date {
        let c = Calendar.current
        return switch id { case "weekly": c.date(byAdding: .day, value: 7, to: d)!; case "biweekly": c.date(byAdding: .day, value: 14, to: d)!; case "yearly": c.date(byAdding: .year, value: 1, to: d)!; default: c.date(byAdding: .month, value: 1, to: d)! }
    }
}

struct Pill: ViewModifier {
    func body(content: Content) -> some View { content.padding(.horizontal, 14).frame(minHeight: 40).background(Color.raised, in: .capsule).frame(minHeight: 44).contentShape(.rect) }
}
/// A key the amount can't take moves it a hair to the side.
nonisolated struct Nudge: GeometryEffect {
    var times: CGFloat
    var animatableData: CGFloat { get { times } set { times = newValue } }
    func effectValue(size: CGSize) -> ProjectionTransform { .init(CGAffineTransform(translationX: 4 * sin(times * .pi * 4), y: 0)) }
}

struct Keypad: View {
    var height: CGFloat = 50
    /// The fourth column, ÷ × − +. It slides in from the right as the number keys narrow.
    var sums = false
    var press: (String) -> Void
    private let rows = [["1", "2", "3", "÷"], ["4", "5", "6", "×"], ["7", "8", "9", "−"], [".", "0", "⌫", "+"]]
    var body: some View {
        VStack(spacing: 7) {
            ForEach(rows, id: \.self) { row in HStack(spacing: 7) {
                    ForEach(row.prefix(3), id: \.self) { KeyCap(label: $0, press: press) }
                    if sums { KeyCap(label: row[3], press: press).transition(Motion.still ? .opacity : .move(edge: .trailing).combined(with: .opacity)) }
                }
                .frame(height: height)
            }
        }
    }
}
private struct KeyCap: View {
    var label: String
    var press: (String) -> Void
    @State private var repeating: Task<Void, Never>?
    var body: some View {
        let op = Amount.operators.contains(Character(label))
        Button { if repeating == nil { press(label) } } label: {
            Group { if label == "⌫" { Image(systemName: "delete.backward") } else { Text(label) } }
                .font(.system(size: op ? 24 : 26, weight: .medium)).foregroundStyle(op ? Color.muted : .ink)
                .frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(.rect)
        }
        .buttonStyle(KeyStyle(op: op))
        .simultaneousGesture(LongPressGesture(minimumDuration: 0.4).onEnded { _ in
            guard label == "⌫" else { return }
            repeating = Task { while !Task.isCancelled { press("⌫"); try? await Task.sleep(for: .milliseconds(90)) } }
        })
        .onLongPressGesture(minimumDuration: .infinity) {} onPressingChanged: { down in if !down { let r = repeating; Task { try? await Task.sleep(for: .milliseconds(30)); r?.cancel(); repeating = nil } } }
        .accessibilityLabel(["⌫": "Delete", "÷": "Divided by", "×": "Times", "−": "Minus", "+": "Plus", ".": "Point"][label] ?? label)
    }
}
private struct KeyStyle: ButtonStyle {
    var op: Bool
    func makeBody(configuration c: Configuration) -> some View {
        c.label
            .background(c.isPressed ? Color.strong : op ? .clear : .raised, in: .rect(cornerRadius: 18, style: .continuous))
            .scaleEffect(c.isPressed ? 0.94 : 1)
            .animation(c.isPressed ? nil : .easeOut(duration: 0.28), value: c.isPressed)
    }
}

/// The six ways to split.
struct SplitSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Binding var division: Division
    var total: Int
    var currency: String
    var canStayOpen: Bool
    var scan: () -> Void
    var keepOpen: () -> Void
    /// Takes the total the items add up to.
    var fill: (Int) -> Void
    @State private var height = PresentationDetent.medium

    private func info(_ m: SplitMode) -> (title: String, note: String) {
        switch m {
        case .equal: ("Split equally", "Everyone ticked owes the same amount.")
        case .exact: ("Split by exact amounts", "Set exactly what each person owes.")
        case .percentage: ("Split by percentages", "Give each person a percentage.")
        case .shares: ("Split by shares", "2 shares pay twice as much as 1.")
        case .adjust: ("Split by adjustment", "Add extra for anyone who had more.")
        case .items: ("Split by items", "Tap the faces of who had each item.")
        }
    }

    var body: some View {
        let parts = division.parts(of: total), problem = (division.mode == .items ? !division.items.isEmpty : total > 0) ? division.problem(total: total, currency: currency) : nil
        NavigationStack {
            ScrollView {
                VStack(spacing: 0) {
                    Text(info(division.mode).title).font(.headline).foregroundStyle(Color.ink)
                    Text(info(division.mode).note).font(.subheadline).foregroundStyle(Color.muted).padding(.top, 2)
                    modes.padding(.vertical, 16)
                    if division.mode == .items { items } else { ForEach(division.people, id: \.self) { row($0, parts[$0] ?? 0) } }
                    if let problem { Text(problem).font(.body.weight(.semibold)).monospacedDigit().foregroundStyle(Color.owe).padding(.top, 10).contentTransition(.numericText()) }
                    if canStayOpen {
                        Button("Leave it open for everyone") { keepOpen() }.buttonStyle(.quiet).padding(.top, 18)
                        Text("Save it as an open split. It counts once someone finishes it.").font(.footnote).foregroundStyle(Color.muted).padding(.top, 2)
                    }
                }
                .multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.horizontal, 20).padding(.bottom, 28)
            }
            .scrollDismissesKeyboard(.immediately)
            .background(Color.sheet)
            .navigationTitle("Split").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { dismiss() } } }
        }
        .overlay { ToastView() }
        .presentationDetents([.medium, .large], selection: $height)
        // A list of items needs the room, also once the keyboard is away.
        .onChange(of: division.mode == .items && !division.items.isEmpty, initial: true) { _, long in if long { height = .large } }
    }

    private var modes: some View {
        HStack(spacing: 8) {
            ForEach(SplitMode.allCases, id: \.self) { m in
                let on = division.mode == m
                Button { if !on { Haptics.tick(); withAnimation(Motion.snap) { division.mode = m } } } label: {
                    Group {
                        switch m {
                        case .equal: Image(systemName: "equal")
                        case .exact: Text("1.23").font(.subheadline.weight(.semibold))
                        case .percentage: Image(systemName: "percent")
                        case .shares: Image(systemName: "chart.bar.fill")
                        case .adjust: Image(systemName: "plus.forwardslash.minus")
                        case .items: Image(systemName: "list.bullet")
                        }
                    }
                    .font(.body.weight(.semibold)).foregroundStyle(on ? Color.onAction : .ink)
                    .frame(width: 46, height: 46).background(on ? Color.action : .raised, in: .circle)
                }
                .buttonStyle(.row).accessibilityLabel(info(m).title).accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }

    private func row(_ id: String, _ cents: Int) -> some View {
        let on = division.included.contains(id), name = id == store.myId ? "You" : store.name(id)
        return HStack(spacing: 12) {
            Avatar(id: id, name: store.name(id), size: 42)
            VStack(alignment: .leading, spacing: 1) {
                Text(name).foregroundStyle(Color.ink).lineLimit(1)
                Text(cents.moneyExact(currency)).font(.footnote).monospacedDigit().foregroundStyle(Color.muted).contentTransition(.numericText())
            }
            Spacer(minLength: 8)
            if division.mode == .equal {
                Button {
                    if on, division.active.count < 2 { return }
                    Haptics.tick(); withAnimation(Motion.menu) { if on { division.included.remove(id) } else { division.included.insert(id) } }
                } label: {
                    Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.system(size: 28)).foregroundStyle(on ? Color.action : .strong).contentTransition(.symbolEffect(.replace)).frame(width: 44, height: 44)
                }
                .buttonStyle(.row).accessibilityLabel("\(name) \(id == store.myId ? "owe" : "owes") a share").accessibilityAddTraits(on ? .isSelected : [])
            } else { stepper(id, name) }
        }
        .frame(minHeight: 62)
    }
    private func stepper(_ id: String, _ name: String) -> some View {
        let v = division.value(id, total: total), step: Double = [.exact: 5000, .percentage: 5, .shares: 1, .adjust: 5000][division.mode] ?? 1
        let shown = division.mode == .percentage ? "\(Division.plain(v))%" : division.mode == .shares ? Division.plain(v) : Int(v).moneyExact(currency)
        return HStack(spacing: 0) {
            IconButton("Less for \(name)", "minus") { change(id, v - step) }
            Button { typed = division.mode == .percentage || division.mode == .shares ? Division.plain(v) : Amount.text(Int(v)); editing = id } label: {
                Text(shown).font(.body.weight(.semibold)).monospacedDigit().foregroundStyle(Color.ink).lineLimit(1).frame(minWidth: 54, minHeight: 44).contentTransition(.numericText(value: v))
            }
            .accessibilityLabel("\(name), \(shown)").accessibilityHint("Types an exact value")
            IconButton("More for \(name)", "plus") { change(id, v + step) }
        }
        .font(.body.weight(.semibold)).foregroundStyle(Color.ink).buttonStyle(.row).background(Color.raised, in: .capsule)
        .alert(name, isPresented: Binding { editing == id } set: { if !$0 { editing = nil } }) {
            TextField("0", text: $typed).keyboardType(.decimalPad)
            Button("Cancel", role: .cancel) {}
            Button("Set") { let n = Double(typed.replacing(",", with: ".")) ?? 0; change(id, division.mode == .percentage || division.mode == .shares ? n : (n * 100).rounded()) }
        }
    }
    @State private var editing: String?
    @State private var typed = ""
    private func change(_ id: String, _ v: Double) {
        Haptics.tick()
        // The first change fixes what everyone had, so the others don't shift under you.
        withAnimation(Motion.snap) { division.included = Set(division.people); division.set(id, v) }
    }

    @FocusState private var naming: String?
    /// The item whose shares are open.
    @State private var measuring: String?
    /// "3,50" is how much of the world types 3.50.
    private func money(_ b: Binding<String>) -> Binding<String> { Binding { b.wrappedValue } set: { b.wrappedValue = $0.replacing(",", with: ".") } }

    @ViewBuilder private var items: some View {
        let bill = itemize(division.items, division.adjustments, order: division.people)
        if division.items.isEmpty {
            Text("Type in what was on the bill, or scan the receipt. The total adds itself up.").font(.subheadline).foregroundStyle(Color.muted).padding(.top, 18).padding(.bottom, 14)
        }
        ForEach($division.items) { $item in
            let what = item.name.isEmpty ? "this item" : item.name
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    TextField("Item", text: $item.name).multilineTextAlignment(.leading).foregroundStyle(Color.ink).focused($naming, equals: item.key).submitLabel(.done)
                    TextField("0", text: money($item.totalText)).keyboardType(.decimalPad).multilineTextAlignment(.trailing).font(.body.weight(.semibold)).monospacedDigit().frame(maxWidth: 110, minHeight: 44).accessibilityLabel("Price of \(what)")
                    IconButton("Remove \(what)", "xmark") { withAnimation(Motion.snap) { division.items.removeAll { $0.key == item.key } } }.font(.footnote.weight(.bold)).foregroundStyle(Color.muted)
                }
                ScrollView(.horizontal) {
                    HStack(spacing: 6) {
                        ForEach(division.people, id: \.self) { p in
                            let on = item.shares[p] != nil
                            Button { if on, item.shares.count < 2 { return }; Haptics.tick(); withAnimation(Motion.snap) { item.shares[p] = on ? nil : ItemShare() } } label: { Avatar(id: p, name: store.name(p), size: 40).opacity(on ? 1 : 0.32).frame(width: 44, height: 44) }
                                .buttonStyle(.row).accessibilityLabel("\(store.first(p)) had \(what)").accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                }
                .scrollIndicators(.hidden)
                if item.shares.count > 1, item.total ?? 0 > 0 {
                    Button { Haptics.tick(); UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil); withAnimation(Motion.snap) { measuring = measuring == item.key ? nil : item.key } } label: {
                        HStack(spacing: 4) { Text(item.uneven ? "Different shares" : "Equal shares"); Image(systemName: "chevron.down").font(.caption2.weight(.bold)).rotationEffect(.degrees(measuring == item.key ? 180 : 0)) }
                            .font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink2).frame(minHeight: 44).contentShape(.rect)
                    }
                    .buttonStyle(.row).accessibilityLabel("\(item.uneven ? "Different shares" : "Equal shares") of \(what)")
                    if measuring == item.key { ItemParts(item: $item, people: division.people, currency: currency) }
                }
            }
            .padding(.vertical, 8).overlay(alignment: .top) { Color.line.frame(height: 0.5) }
        }
        ForEach($division.adjustments) { $a in
            let percent = a.mode == "pct"
            HStack(spacing: 6) {
                TextField("Tax", text: $a.label).multilineTextAlignment(.leading).foregroundStyle(Color.ink)
                TextField("0", text: money($a.valueText)).keyboardType(.decimalPad).multilineTextAlignment(.trailing).font(.body.weight(.semibold)).monospacedDigit().frame(maxWidth: 80, minHeight: 44).accessibilityLabel("\(a.label), \(percent ? "per cent" : "amount")")
                Button { Haptics.tick(); a.mode = percent ? "amount" : "pct" } label: { Text(percent ? "%" : Currency.symbol(currency).trimmingCharacters(in: .whitespaces)).font(.body.weight(.semibold)).foregroundStyle(Color.ink).frame(minWidth: 44, minHeight: 36).background(Color.raised, in: .capsule).frame(minHeight: 44) }
                    .buttonStyle(.row).accessibilityLabel(percent ? "Per cent. Switch to an amount" : "Amount. Switch to per cent")
                IconButton("Remove \(a.label)", "xmark") { withAnimation(Motion.snap) { division.adjustments.removeAll { $0.key == a.key } } }.font(.footnote.weight(.bold)).foregroundStyle(Color.muted)
            }
            .overlay(alignment: .top) { Color.line.frame(height: 0.5) }
        }
        HStack(spacing: 10) {
            Button("Add an item", systemImage: "plus") {
                let new = BillItem(shares: Dictionary(uniqueKeysWithValues: (division.active.isEmpty ? division.people : division.active).map { ($0, ItemShare()) }))
                withAnimation(Motion.snap) { division.items.append(new) }
                naming = new.key
            }
            if !division.items.isEmpty {
                Menu("Tax or tip") {
                    ForEach([("Tax", "tax"), ("Service charge", "service"), ("Tip", "service"), ("Discount", "discount")], id: \.0) { label, kind in
                        Button(label) { withAnimation(Motion.snap) { division.adjustments.append(BillAdjustment(kind: kind, label: label, mode: kind == "discount" ? "amount" : "pct")) } }
                    }
                }
            }
        }
        .buttonStyle(.quiet).padding(.top, 8)
        // What you type here is the bill, so the expense's amount follows it. A scan keeps the total printed on the paper until a price changes.
        .onChange(of: bill.total) { _, now in if now > 0 { fill(now) } }
        if division.items.isEmpty { Button { scan() } label: { Label("Scan a receipt", systemImage: "camera") }.buttonStyle(.quiet).padding(.top, 4) }
        if bill.total > 0 {
            VStack(spacing: 0) {
                HStack { Text("Bill total"); Spacer(); Text(bill.total.moneyExact(currency)).monospacedDigit() }.font(.body.weight(.semibold)).foregroundStyle(Color.ink).frame(minHeight: 44)
                ForEach(division.people.filter { (bill.owed[$0] ?? 0) != 0 }, id: \.self) { p in
                    HStack(spacing: 10) { Avatar(id: p, name: store.name(p), size: 26); Text(p == store.myId ? "You" : store.name(p)).lineLimit(1); Spacer(); Text((bill.owed[p] ?? 0).moneyExact(currency)).monospacedDigit().contentTransition(.numericText()) }
                        .foregroundStyle(Color.ink).frame(minHeight: 38).accessibilityElement(children: .combine)
                }
            }
            .padding(.top, 14)
        }
    }
}

/// Who had how much of one item: by portions, per cent or an amount, each person their own way.
private struct ItemParts: View {
    @Environment(Store.self) private var store
    @Binding var item: BillItem
    var people: [String]
    var currency: String
    @State private var typing: String?
    @State private var typed = ""

    var body: some View {
        let total = item.total ?? 0, (list, gap) = item.amounts(order: people), pays = Dictionary(uniqueKeysWithValues: list.map { ($0.0, $0.1) })
        VStack(spacing: 0) {
            ForEach(people.filter { item.shares[$0] != nil }, id: \.self) { p in
                let share = item.shares[p] ?? ItemShare(), name = p == store.myId ? "You" : store.name(p), now = pays[p] ?? 0
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(p == store.myId ? "You" : store.first(p)).foregroundStyle(Color.ink)
                        Text(now.moneyExact(currency)).font(.footnote).monospacedDigit().foregroundStyle(Color.muted).contentTransition(.numericText())
                    }
                    .lineLimit(1)
                    Spacer(minLength: 0)
                    Menu {
                        Picker("Measure by", selection: Binding { share.mode } set: { m in change(p, share.measured(m, now: now, of: total)) }) {
                            Text("Portions").tag("portion"); Text("Per cent").tag("pct"); Text("Amount").tag("exact")
                        }
                    } label: { Text(unit(share.mode)).font(.body.weight(.semibold)).foregroundStyle(Color.ink).frame(width: 44, height: 44).background(Color.raised, in: .circle) }
                        .accessibilityLabel("Measure \(name) by \(share.mode == "pct" ? "per cent" : share.mode == "exact" ? "amount" : "portions")")
                    HStack(spacing: 0) {
                        IconButton("Less for \(name)", "minus") { change(p, share.step(-1, of: total)) }
                        Button { typed = share.typed; typing = p } label: { Text(share.typed).monospacedDigit().lineLimit(1).frame(minWidth: 44, minHeight: 44).contentTransition(.numericText()) }
                            .accessibilityLabel("\(name), \(share.typed) \(unit(share.mode))").accessibilityHint("Types an exact value")
                        IconButton("More for \(name)", "plus") { change(p, share.step(1, of: total)) }
                    }
                    .font(.body.weight(.semibold)).foregroundStyle(Color.ink).buttonStyle(.row).background(Color.raised, in: .capsule)
                }
                .frame(minHeight: 54)
                .alert(name, isPresented: Binding { typing == p } set: { if !$0 { typing = nil } }) {
                    TextField("0", text: $typed).keyboardType(.decimalPad)
                    Button("Cancel", role: .cancel) {}
                    Button("Set") { change(p, share.set(Double(typed.replacing(",", with: ".")) ?? 0, of: total)) }
                }
            }
            if gap != 0 { Text(gap > 0 ? "\(gap.moneyExact(currency)) of this isn't shared out yet" : "\((-gap).moneyExact(currency)) more than it cost").font(.subheadline.weight(.semibold)).foregroundStyle(Color.owe).padding(.vertical, 6) }
        }
    }
    private func unit(_ m: String) -> String { m == "pct" ? "%" : m == "exact" ? Currency.symbol(currency).trimmingCharacters(in: .whitespaces) : "×" }
    private func change(_ p: String, _ s: ItemShare) { Haptics.tick(); withAnimation(Motion.snap) { item.shares[p] = s } }
}
