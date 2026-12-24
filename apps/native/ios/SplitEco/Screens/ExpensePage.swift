import SwiftUI

struct ExpensePage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    var id: String
    @State private var fetched: Expense?
    @State private var missing = false
    @State private var comments: [Comment]?
    @State private var draft = ""
    @State private var sending = false
    @State private var busy = false
    @State private var shake = 0

    private nonisolated struct One: Decodable, Sendable { var expense: Expense }
    private nonisolated struct Many: Decodable, Sendable { var comments: [Comment] }
    private nonisolated struct Sent: Decodable, Sendable { var comment: Comment }

    var body: some View {
        ZStack {
            Color.page.ignoresSafeArea()
            if let e = store.expense(id) ?? fetched { page(e) }
            else if missing { EmptyNote(title: "This expense isn't here any more", note: "Someone may have deleted it.") }
            else { ProgressView() }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbarVisibility(.hidden, for: .tabBar)
        .task {
            if store.expense(id) == nil {
                do { let r: One = try await store.api.get("/splits/expenses/\(id)"); withAnimation(Motion.fade) { fetched = r.expense } } catch { missing = true }
            }
        }
        // Someone else's comment arrives with the same event that refreshes the lists.
        .task(id: store.savedAt) {
            if let r: Many = try? await store.api.get("/splits/expenses/\(id)/comments") { withAnimation(Motion.page) { comments = r.comments } }
        }
    }

    private func page(_ e: Expense) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                head(e).padding(.horizontal, 20).padding(.top, 6).padding(.bottom, 16)
                if e.isOpen { openCard(e).padding(.horizontal, 20).padding(.bottom, 14) }
                section { people(e) }
                if let items = e.draftState?.billItems, !items.isEmpty {
                    section {
                        label("Items")
                        ForEach(items) { i in HStack { Text(i.name); Spacer(); Text((i.total ?? 0).moneyExact(e.currency)).monospacedDigit() }.foregroundStyle(Color.ink).frame(minHeight: 30) }
                    }
                }
                if let n = e.notes, !n.isEmpty { section { label("Notes"); Text(n).foregroundStyle(Color.ink).padding(.top, 2) } }
                section {
                    label("Comments")
                    if let comments { if comments.isEmpty { Text("No comments yet.").font(.subheadline).foregroundStyle(Color.muted).padding(.top, 2) }; ForEach(comments) { comment($0) } }
                }
            }
            .padding(.bottom, 20)
        }
        .scrollIndicators(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom) { composer }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Edit", systemImage: "pencil") { nav.compose(.edit(e)) }
                Menu("More", systemImage: "ellipsis") {
                    Button("Add again", systemImage: "repeat") { nav.compose(.again(e)) }
                    let homes = store.homes(for: e)
                    if e.groupId != store.personal?.id { ForEach(homes) { g in Button("Move to Personal", systemImage: "folder") { move(e, to: g) } } }
                    else if !homes.isEmpty {
                        Menu("Move to a group", systemImage: "folder") {
                            ForEach(homes) { g in Button(g.name, systemImage: g.type.symbol) { move(e, to: g) } }
                        }
                    }
                    Button("Delete", systemImage: "trash", role: .destructive) { dismiss(); Task { try? await Task.sleep(for: .milliseconds(420)); store.delete(e) } }
                }
            }
        }
    }

    private func section<C: View>(@ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 0) { content() }.padding(.horizontal, 20).padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading)
            .overlay(alignment: .top) { Color.line.frame(height: 0.5) }
    }
    private func label(_ t: String) -> some View { Text(t).font(.footnote.weight(.semibold)).foregroundStyle(Color.muted).padding(.bottom, 4).accessibilityAddTraits(.isHeader) }

    private func head(_ e: Expense) -> some View {
        HStack(alignment: .top, spacing: 16) {
            CategoryDisc(category: e.category, size: 60)
            VStack(alignment: .leading, spacing: 2) {
                Text(e.description).font(.title3).foregroundStyle(Color.ink)
                Text(e.amountCents.moneyExact(e.currency)).font(.system(size: 36, weight: .bold)).monospacedDigit().foregroundStyle(Color.ink).minimumScaleFactor(0.5).lineLimit(1).contentTransition(.numericText(value: Double(e.amountCents)))
                Text([e.category.label, Day.date(e.expenseDate).formatted(.dateTime.day().month(.wide)), store.group(e.groupId)?.name].compactMap { $0 }.joined(separator: " · ") + (e.recurringRuleId != nil ? " · repeats" : ""))
                    .font(.footnote).foregroundStyle(Color.muted)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func openCard(_ e: Expense) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) { LiveDot(); Text("Started by \(store.first(e.createdBy) == "You" ? "you" : store.first(e.createdBy))").fontWeight(.semibold).foregroundStyle(Color.ink) }
            Text("Open splits don't count in balances until someone finishes them.").font(.subheadline).foregroundStyle(Color.muted)
            Button(busy ? "Saving…" : "Finish split") { finish(e) }.buttonStyle(.main).disabled(busy).modifier(Shake(times: CGFloat(shake))).padding(.top, 10)
        }
        .padding(16).background(Color.card, in: .rect(cornerRadius: 22, style: .continuous))
    }

    @ViewBuilder private func people(_ e: Expense) -> some View {
        let extra = e.payers.map(\.userId).filter { p in !e.shares.contains { $0.userId == p } }
        ForEach(e.payers.map(\.userId) + e.shares.map(\.userId).filter { s in !e.payers.contains { $0.userId == s } }, id: \.self) { p in
            let paid = e.payers.first { $0.userId == p }?.paidCents ?? 0, owes = extra.contains(p) ? 0 : e.shares.first { $0.userId == p }?.owedCents ?? 0
            HStack(spacing: 12) {
                Avatar(id: p, name: store.name(p), size: paid > 0 ? 42 : 34)
                let you = p == store.myId, a = paid.moneyExact(e.currency), b = owes.moneyExact(e.currency)
                Text(paid > 0 ? "\(store.first(p)) paid \(a)" + (owes > 0 ? " and \(you ? "owe" : "owes") \(b)" : "") : owes == 0 && e.isOpen ? "\(store.first(p)) \(you ? "haven't" : "hasn't") claimed yet" : "\(store.first(p)) \(you ? "owe" : "owes") \(b)")
                    .font(paid > 0 ? .body : .subheadline).monospacedDigit().foregroundStyle(paid > 0 ? Color.ink : .muted)
                Spacer(minLength: 0)
            }
            .frame(minHeight: paid > 0 ? 54 : 44).padding(.leading, paid > 0 ? 0 : 22)
        }
    }

    private func comment(_ c: Comment) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Avatar(id: c.authorUserId, name: c.authorName, size: 34)
            VStack(alignment: .leading, spacing: 1) {
                Text("\(c.authorUserId == store.myId ? "You" : c.authorName) · \(Day.label(Day.instant(c.createdAt)))").font(.footnote).foregroundStyle(Color.muted)
                Text(c.body).foregroundStyle(Color.ink)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 7).accessibilityElement(children: .combine).transition(.move(edge: .bottom).combined(with: .opacity))
    }

    private var composer: some View {
        let ready = !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return HStack(alignment: .bottom, spacing: 6) {
            TextField("Add a comment", text: $draft, axis: .vertical).lineLimit(1...4).padding(.leading, 18).padding(.vertical, 13).foregroundStyle(Color.ink)
            Button(action: send) { Image(systemName: "arrow.up").font(.body.bold()).foregroundStyle(ready ? Color.onAction : .muted).frame(width: 36, height: 36).background(ready ? Color.action : .clear, in: .circle).frame(width: 48, height: 48).contentShape(.rect) }
                .accessibilityLabel("Send").disabled(!ready || sending)
        }
        .glassy(.rect(cornerRadius: 24))
        .padding(.horizontal, 16).padding(.bottom, 8)
        .animation(Motion.snap, value: ready)
    }

    private func send() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !sending else { return }
        sending = true; draft = ""
        Task {
            defer { sending = false }
            do {
                let r: Sent = try await store.api.send("POST", "/splits/expenses/\(id)/comments", body: ["body": text, "authorName": store.me?.displayName ?? "Someone"])
                withAnimation(Motion.page) { comments = (comments ?? []).filter { $0.id != r.comment.id } + [r.comment] }
            } catch { draft = text; store.say(error) }
        }
    }

    /// Turns an open split into a real one, when it adds up.
    private func finish(_ e: Expense) {
        let d = Division(of: e, people: store.group(e.groupId)?.members.map(\.userId) ?? [])
        if let problem = d.problem(total: e.amountCents, currency: e.currency) {
            Haptics.error(); withAnimation(.linear(duration: 0.38)) { shake += 1 }; store.say(problem); return
        }
        busy = true
        var b = body(e, d)
        b.omitGroup = true
        Task {
            defer { busy = false }
            do { try await store.save(b, editing: e.id, key: UUID().uuidString); Haptics.success(); dismiss(); store.say("\(e.description) is finished"); await store.refresh() } catch { store.say(error) }
        }
    }
    private func body(_ e: Expense, _ d: Division) -> ExpenseBody {
        ExpenseBody(groupId: e.groupId, description: e.description, category: e.category, currency: e.currency, amountCents: e.amountCents, splitMethod: d.mode.method, paidByUserId: e.paidByUserId,
            payers: e.payers.count > 1 ? e.payers : nil, participants: d.inputs(total: e.amountCents), expenseDate: String(e.expenseDate.prefix(10)), notes: e.notes, eventId: e.eventId, receiptUrl: e.receiptUrl)
    }
    private func move(_ e: Expense, to g: SplitGroup) {
        nonisolated struct Person: Encodable, Sendable { var userId: String }
        // It's split equally with everyone where it lands.
        nonisolated struct Move: Encodable, Sendable { var groupId: String; var splitMethod = "equal"; var paidByUserId: String; var participants: [Person] }
        let change = Move(groupId: g.id, paidByUserId: store.myId, participants: g.members.map { Person(userId: $0.userId) })
        Task {
            do { let _: API.Empty = try await store.api.send("PATCH", "/splits/expenses/\(e.id)", body: change); Haptics.success(); store.say("Moved to \(g.name)"); await store.refresh() } catch { store.say(error) }
        }
    }
}
