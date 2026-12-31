import CoreImage.CIFilterBuiltins
import SwiftUI

// MARK: The card

/// The picture: always light, 360 points wide and drawn at three times that. The total, the expenses, how it adds up and, when they owe
/// you, a code to scan and your UPI ID. Nothing else.
struct RequestCard: View {
    static let width: CGFloat = 360
    var kind: PaymentRequest.Kind
    var cents: Int
    var sum: PairSum
    var from: String
    var to: String
    var upi: String?
    var at: Date

    private static let ink = Color(hex: 0x14161A), muted = Color(hex: 0x5B6270), line = Color(hex: 0xE3E6EB)
    var body: some View {
        let a = firstName(from), b = firstName(to), places = (sum.groups + (sum.withoutGroup ? ["No group"] : [])).joined(separator: ", ")
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 7) { BrandCoin(size: 21); Text("SplitEco").font(.system(size: 13, weight: .bold)) }
            Text(kind == .ask ? "\(b) owes \(a)" : "\(a) sent \(b)").font(.system(size: 15, weight: .semibold)).foregroundStyle(Self.muted).lineLimit(1).padding(.top, 18)
            Text(cents.money(sum.currency)).font(.system(size: 44, weight: .bold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.3)
            Text("\(countExpenses(sum.expenseCount)), \(sum.expenseTotalCents.money(sum.currency)) in all").font(.system(size: 13)).foregroundStyle(Self.muted).lineLimit(1).minimumScaleFactor(0.7).padding(.top, 6)
            if !places.isEmpty { Text(places).font(.system(size: 13)).foregroundStyle(Self.muted).lineLimit(1).padding(.top, 2) }
            VStack(spacing: 6) {
                ForEach(sumLines(kind, cents: cents, sum, from: from, to: to), id: \.self) { l in
                    if l.total { Self.line.frame(height: 1).padding(.vertical, 3) }
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(l.label).lineLimit(1); Spacer(minLength: 0)
                        Text(l.value(sum.currency)).monospacedDigit().lineLimit(1).fixedSize()
                    }
                    .font(.system(size: 14, weight: l.total ? .bold : .regular))
                }
            }
            .padding(.top, 20)
            if kind == .ask, let upi, sum.currency == "INR" {
                HStack(spacing: 13) {
                    if let code = Self.code(upiCode(upi, name: from, cents: cents)) { Image(uiImage: code).interpolation(.none).resizable().frame(width: 101, height: 101).padding(6).background(.white, in: .rect(cornerRadius: 8)) }
                    VStack(alignment: .leading, spacing: 3) {
                        Text("Scan with any UPI app, or pay to").font(.system(size: 13)).foregroundStyle(Self.muted)
                        // An ID has to be read and typed, so it wraps instead of being cut.
                        Text(upi).font(.system(size: 14, weight: .bold))
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 0)
                }
                .padding(11).background(Color(hex: 0xF4F5F7), in: .rect(cornerRadius: 14)).padding(.top, 20)
            }
            Text(at.formatted(date: .abbreviated, time: .shortened)).font(.system(size: 11.5)).foregroundStyle(Self.muted).padding(.top, 16)
        }
        .foregroundStyle(Self.ink).padding(24).frame(width: Self.width, alignment: .leading).background(.white)
        .environment(\.colorScheme, .light).dynamicTypeSize(.large)
    }
    private static func code(_ text: String) -> UIImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8); f.correctionLevel = "M"
        // Whole pixels for each square: soft edges make a code hard to scan.
        guard let out = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)), let img = CIContext().createCGImage(out, from: out.extent) else { return nil }
        return UIImage(cgImage: img)
    }
    func picture() -> UIImage? { let r = ImageRenderer(content: self); r.scale = 3; r.isOpaque = true; return r.uiImage }
}

// MARK: Sharing it

/// Who a card is for. A currency and an amount when it starts from what they owe in one group.
struct CardFor: Identifiable { var person: String; var money: Money?; var id: String { person } }

/// Ask someone without an account to pay, or tell them you've paid. The card is shown as it will go out.
struct ShareRequest: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var target: CardFor
    @State private var sums: [PairSum]?
    @State private var failed = false
    @State private var currency = ""
    @State private var text = ""
    @State private var upi = ""
    @State private var problem: String?
    @State private var busy = false
    @State private var at = Date.now

    private var sum: PairSum? { sums?.first { $0.currency == currency } }
    private var kind: PaymentRequest.Kind { sum.map { $0.balanceCents < 0 } == true ? .sent : .ask }
    private var whole: Int { abs(sum?.balanceCents ?? 0) }
    private var cents: Int? { typedAmount(text).flatMap { $0 <= whole ? $0 : nil } }
    private var name: String { store.name(target.person) }

    var body: some View {
        NavigationStack {
            Group {
                if let sum { form(sum) }
                else if sums != nil { EmptyNote(title: "You and \(firstName(name)) are settled up", note: "There's nothing to ask for.") }
                else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } } }
                else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.sheet)
            .navigationTitle(kind == .ask ? "Ask \(firstName(name)) to pay" : "Tell \(firstName(name)) you\u{2019}ve paid").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
        }
        .presentationDetents([.large]).presentationDragIndicator(.visible)
        .overlay { ToastView() }
        .task { await load() }
    }

    private func card(_ sum: PairSum) -> RequestCard { RequestCard(kind: kind, cents: cents ?? whole, sum: sum, from: store.me?.displayName ?? "Me", to: name, upi: store.handles[store.myId], at: at) }
    private func form(_ sum: PairSum) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let sums, sums.count > 1 {
                    Picker("Which balance", selection: Binding { currency } set: { c in Haptics.tick(); if let s = sums.first(where: { $0.currency == c }) { start(s) } }) { ForEach(sums, id: \.currency) { Text(abs($0.balanceCents).moneyShort($0.currency)).tag($0.currency) } }.pickerStyle(.segmented)
                }
                ViewThatFits(in: .horizontal) { card(sum); card(sum).scaleEffect(0.86).frame(width: 310).clipped() }
                    .clipShape(.rect(cornerRadius: 22, style: .continuous)).overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Color.line, lineWidth: 1))
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .ignore).accessibilityLabel("The card: \((cents ?? whole).moneyExact(sum.currency)), how it adds up\(kind == .ask && store.handles[store.myId] != nil ? ", a code to scan and your UPI ID" : "")")
                VStack(alignment: .leading, spacing: 6) {
                    Text(kind == .ask ? "Amount" : "Amount you sent").font(.subheadline.weight(.semibold)).foregroundStyle(Color.muted)
                    TextField("0", text: $text).keyboardType(.decimalPad).font(.title3.weight(.semibold)).monospacedDigit().padding(.horizontal, 16).frame(minHeight: 50).background(Color.raised, in: .rect(cornerRadius: 14))
                        .accessibilityLabel("Amount")
                    if let t = typedAmount(text), t > whole { Text("Up to \(whole.moneyExact(sum.currency)), which is what's owed").font(.footnote).foregroundStyle(Color.owe) }
                }
                if kind == .ask, sum.currency == "INR", store.handles[store.myId] == nil { addUpi }
                Button(busy ? "Opening…" : "Share") { send(sum) }.buttonStyle(.main).disabled(busy || cents == nil)
                Button("Copy link") { copy(sum) }.buttonStyle(.quiet).disabled(busy || cents == nil).frame(maxWidth: .infinity)
                Text("The link works for 60 days and shows only what's between the two of you.").font(.footnote).foregroundStyle(Color.muted)
            }
            .padding(.horizontal, 20).padding(.vertical, 12)
        }
        .scrollDismissesKeyboard(.interactively)
    }
    private var addUpi: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Add your UPI ID, so \(firstName(name)) can pay from the card").font(.subheadline.weight(.semibold)).foregroundStyle(Color.muted)
            HStack(spacing: 8) {
                TextField("name@bank", text: $upi).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done).onSubmit(saveUpi)
                    .padding(.horizontal, 16).frame(minHeight: 48).background(Color.raised, in: .rect(cornerRadius: 14))
                Button("Save", action: saveUpi).buttonStyle(.quiet).disabled(upi.isEmpty)
            }
            Text(problem ?? "You can also share without one.").font(.footnote).foregroundStyle(problem == nil ? Color.muted : .owe)
        }
    }

    private func start(_ s: PairSum, atMost: Int = .max) { currency = s.currency; text = Amount.text(s.balanceCents > 0 ? min(s.balanceCents, atMost) : -s.balanceCents) }
    private func load() async {
        guard sums == nil else { return }
        do {
            let all = try await store.sums(with: target.person)
            if let first = all.first(where: { $0.currency == target.money?.currency }) ?? all.first { start(first, atMost: first.currency == target.money?.currency ? target.money?.amountCents ?? .max : .max) }
            sums = all
            // To know a link they already have.
            try? await store.fetchRequests()
        } catch { failed = true }
    }
    private func saveUpi() {
        let u = upi.trimmingCharacters(in: .whitespaces)
        guard isUpi(u) else { Haptics.error(); problem = "A UPI ID looks like name@bank"; return }
        Task { do { try await store.setUpi(u); Haptics.success(); problem = nil } catch { store.say(error) } }
    }

    private func send(_ sum: PairSum) {
        guard let cents, !busy, let picture = card(sum).picture() else { return }
        make(sum, cents) { r, before in
            // The link goes inside the words: some apps drop a separate address when there is a picture.
            let items: [Any] = [picture, "\(shareWords(kind, cents.moneyExact(sum.currency), to: name))\n\(r.link.absoluteString)"]
            if await SystemShare.show(items) { finish(sum, cents); return }
            // Nothing went out: take a new link back, and leave one they already have as it was.
            if r.createdAt == r.sharedAt { try? await store.stop(r) }
            else if let before, before.amountCents != cents { _ = try? await store.ask(target.person, cents: before.amountCents, currency: sum.currency) }
        }
    }
    private func copy(_ sum: PairSum) {
        guard let cents, !busy else { return }
        make(sum, cents) { r, _ in UIPasteboard.general.url = r.link; Haptics.success(); store.say("Link copied"); dismiss() }
    }
    private func make(_ sum: PairSum, _ cents: Int, then: @escaping (PaymentRequest, PaymentRequest?) async -> Void) {
        busy = true
        let before = store.requests.first { $0.personUserId == target.person && $0.currency == sum.currency }
        Task { defer { busy = false }; do { await then(try await store.ask(target.person, cents: cents, currency: sum.currency), before) } catch { store.say(error) } }
    }
    private func finish(_ sum: PairSum, _ cents: Int) {
        Haptics.success()
        store.say(kind == .ask ? "Request for \(cents.moneyExact(sum.currency)) shared" : "Told \(firstName(name)) you've paid")
        dismiss()
    }
}

extension UIApplication {
    /// Whatever is on top now, for the system's own sheets.
    var topmost: UIViewController? {
        var top = connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }
}
@MainActor enum SystemShare {
    /// The system's share sheet. True once something was sent, saved or copied; false when it was closed.
    static func show(_ items: [Any]) async -> Bool {
        guard let top = UIApplication.shared.topmost else { return false }
        return await withCheckedContinuation { c in
            let v = UIActivityViewController(activityItems: items, applicationActivities: nil)
            var answered = false
            func answer(_ sent: Bool) { if !answered { answered = true; c.resume(returning: sent) } }
            v.completionWithItemsHandler = { [weak v] kind, done, _, _ in
                if done || kind == nil { return answer(done) }
                // One app was opened and left again. The sheet may still be up for another try, and then this is called once more.
                Task { try? await Task.sleep(for: .seconds(1)); if v?.presentingViewController == nil { answer(false) } }
            }
            v.popoverPresentationController?.sourceView = top.view
            top.present(v, animated: true)
        }
    }
}

// MARK: On their page

/// An open card: shared, opened, then "says they've paid", which waits for you. Nothing clears until you say the money came.
struct RequestPanel: View {
    @Environment(Store.self) private var store
    var request: PaymentRequest
    @State private var busy = false
    @State private var stopping = false

    var body: some View {
        let name = store.name(request.personUserId), w = request.words(name)
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) { Text(w.title).fontWeight(.semibold).foregroundStyle(Color.ink); Text(w.text).font(.subheadline).foregroundStyle(Color.muted) }.accessibilityElement(children: .combine)
            if request.state == "said_paid" {
                HStack(spacing: 10) {
                    Button("Not yet") { run { try await store.notYet(request); store.say("\(firstName(name)) will see that it hasn't come yet") } }.buttonStyle(ChipStyle())
                    Button("Yes, it came") { confirm(name) }.buttonStyle(ChipStyle(on: true))
                }
            } else {
                Wrap(gap: 8) {
                    Link("See what \(firstName(name)) gets", destination: URL(string: request.link.absoluteString + "#see")!).buttonStyle(.quiet)
                    Button("Stop the link") { stopping = true }.buttonStyle(.quiet)
                }
            }
        }
        .disabled(busy).padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color.card, in: .rect(cornerRadius: 22, style: .continuous))
        .confirmationDialog("Stop this link?", isPresented: $stopping, titleVisibility: .visible) {
            Button("Stop the link", role: .destructive) { run { try await store.stop(request) } }
        } message: { Text("\(firstName(name)) won't be able to open it any more. Your balance stays as it is.") }
    }
    private func confirm(_ name: String) {
        run {
            let owed = store.people.first { $0.userId == request.personUserId }?.netBalances?.first { $0.currency == request.currency }?.amountCents ?? 0
            let paid = try await store.confirm(request), left = paid.map { owed - $0.amountCents } ?? 0
            Haptics.success()
            store.say(paid == nil ? "This was already settled, so nothing was added" : left > 0 ? "\(left.moneyExact(request.currency)) still to come from \(firstName(name))" : "All square with \(firstName(name))")
        }
    }
    private func run(_ work: @escaping () async throws -> Void) { busy = true; Task { defer { busy = false }; do { try await work() } catch { store.say(error) } } }
}

// MARK: Remind everyone

/// Everyone who owes you in a group, each with their own amount. People with an account get a reminder with one tap. The others get a
/// Share button each, because nothing can write to them for you.
struct RemindEveryone: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var group: String
    @State private var results: [String: Store.Reminded] = [:]
    @State private var busy = false
    @State private var sharing: CardFor?

    var body: some View {
        let (all, youOwe) = store.owers(in: group), left = all.filter { $0.joined && (results[$0.id] == nil || results[$0.id] == .failed) }
        NavigationStack {
            List {
                Section {
                    ForEach(all) { row($0) }
                } header: {
                    Text(all.isEmpty ? "Nobody owes you here any more." : "Only people who owe you in \(store.group(group)?.name ?? "this group"). Each one sees just their own amount.").textCase(nil).font(.subheadline).foregroundStyle(Color.muted)
                } footer: { if !youOwe.isEmpty { Text("You owe \(nameList(youOwe.map(firstName))), so no reminder goes there.") } }
                .listRowBackground(Color.cell)
            }
            .scrollContentBackground(.hidden).background(Color.grouped)
            .navigationTitle("Remind everyone").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if !left.isEmpty || busy {
                    Button(busy ? "Sending…" : "Remind \(nameList(left.map { firstName($0.name) }))") { remind(left) }.buttonStyle(.main).disabled(busy).padding(.horizontal, 16).padding(.vertical, 10).background(Color.grouped)
                }
            }
        }
        .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
        .overlay { ToastView() }
        .sheet(item: $sharing) { ShareRequest(target: $0).sheetCorners() }
        .task { try? await store.fetchRequests() }
    }
    private func row(_ o: Ower) -> some View {
        HStack(spacing: 12) {
            Avatar(id: o.id, name: o.name, size: 40)
            VStack(alignment: .leading, spacing: 2) {
                Ends { Text(o.name).foregroundStyle(Color.ink) } tail: { Text(o.owes.map { $0.amountCents.moneyExact($0.currency) }.joined(separator: " + ")).fontWeight(.semibold).monospacedDigit().foregroundStyle(Color.owed) }
                Text(note(o)).font(.footnote).foregroundStyle(results[o.id] == .failed ? Color.owe : .muted)
            }
            if !o.joined, let ask = o.ask { Button("Share") { sharing = CardFor(person: o.id, money: ask) }.buttonStyle(.quiet).accessibilityLabel("Share the card with \(o.name)") }
            else if results[o.id] == .sent { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(Color.owed).accessibilityHidden(true) }
        }
        .padding(.vertical, 4)
    }
    private func note(_ o: Ower) -> String {
        if o.joined {
            return switch results[o.id] {
            case .sent?: "Reminder sent"
            case .already?: "Already reminded in the last hour"
            case .off?: "Has reminders turned off"
            case .failed?: "Not sent. Check your connection and try again."
            case nil: busy ? "Sending…" : "Gets a reminder in SplitEco"
            }
        }
        if o.ask == nil { return "You and \(firstName(o.name)) are even, or you owe more, across your other groups" }
        guard let r = store.requests.first(where: { r in r.personUserId == o.id && r.kind == .ask && o.owes.contains { $0.currency == r.currency } }) else { return "Not on SplitEco, so send the card" }
        return r.state == "said_paid" ? "Says they've paid. Check it on their page." : r.openedAt == nil ? "Shared, not opened yet" : "Shared, and opened"
    }
    private func remind(_ who: [Ower]) {
        busy = true
        Task {
            for o in who { let r = await store.remind(o, group: group); withAnimation(Motion.menu) { results[o.id] = r } }
            busy = false
            if who.contains(where: { results[$0.id] == .sent }) { Haptics.success() }
        }
    }
}
