import SwiftUI

/// Pick a balance if there are several, say how it was paid, and the coin closes.
struct SettleUp: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    var group: String?
    var person: String?
    @State private var choices: [Settling]?
    @State private var picked: Settling?
    @State private var failed = false
    @State private var detent = PresentationDetent.medium

    var body: some View {
        NavigationStack {
            Group {
                if let s = picked { Pay(settling: s, place: store.group(group)?.name) }
                else if let c = choices, !c.isEmpty { list(c) }
                else if choices != nil {
                    EmptyNote(title: person == nil ? "Everyone is settled up" : "You're already settled up", note: "There's nothing to pay here.")
                } else if failed { EmptyNote(title: "Couldn't load this", note: "Check your connection, then try again.", action: "Try again") { failed = false; Task { await load() } } }
                else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.sheet)
            .navigationTitle("Settle up").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
        }
        .presentationDetents([.fraction(0.68), .large])
        .presentationDragIndicator(.visible)
        .overlay { ToastView() }
        .task { await load() }
    }

    private func list(_ c: [Settling]) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                Text("Pick a balance").font(.subheadline).foregroundStyle(Color.muted).padding(.bottom, 8)
                ForEach(c) { s in
                    let owe = s.from == store.myId, p = owe ? s.to : s.from
                    Button { withAnimation(Motion.page) { picked = s } } label: {
                        HStack(spacing: 12) { Avatar(id: p, name: store.name(p), size: 44); Text(store.name(p)).foregroundStyle(Color.ink); Spacer(); Owing(money: Money(currency: s.currency, amountCents: owe ? -s.cents : s.cents)) }
                            .frame(minHeight: 62).contentShape(.rect).accessibilityElement(children: .combine)
                    }
                    .buttonStyle(.row)
                }
            }
            .padding(.horizontal, 20).padding(.vertical, 10)
        }
    }

    private func load() async {
        guard choices == nil else { return }
        var out: [Settling] = []
        if let group {
            do {
                let b: GroupBalances = try await store.api.get("/splits/groups/\(group)/balances")
                out = b.transfers.filter { $0.fromUserId == store.myId || $0.toUserId == store.myId }.map { Settling(group: group, from: $0.fromUserId, to: $0.toUserId, currency: $0.currency, cents: $0.amountCents) }
            } catch { failed = true; return }
        } else {
            for f in store.people { for m in f.netBalances ?? [] where m.amountCents != 0 {
                let owe = m.amountCents < 0
                out.append(Settling(group: f.sharedGroupIds?.first, from: owe ? store.myId : f.userId, to: owe ? f.userId : store.myId, currency: m.currency, cents: abs(m.amountCents)))
            } }
        }
        if let person { out = out.filter { $0.from == person || $0.to == person } }
        // What you owe comes first.
        out.sort { ($0.from == store.myId ? 0 : 1, -$0.cents) < ($1.from == store.myId ? 0 : 1, -$1.cents) }
        choices = out
        if out.count == 1 { picked = out[0] }
    }
}

private struct Pay: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    var settling: Settling
    var place: String?
    @State private var method = "cash"
    @State private var amount = ""
    @State private var typing = false
    @State private var typed = ""
    @State private var opened = false
    @State private var saving = false
    @State private var done = false
    @State private var gap = 1.0
    @State private var pop = false
    @State private var key = UUID().uuidString

    private var cents: Int { Amount.cents(amount) }
    private var iPay: Bool { settling.from == store.myId }
    private var other: String { iPay ? settling.to : settling.from }
    private var upi: String? { iPay && settling.currency == "INR" ? store.handles[settling.to] : nil }
    private var left: Int { settling.cents - cents }

    var body: some View {
        ScrollView { if done { closing } else { form } }
            .scrollBounceBehavior(.basedOnSize)
            .onAppear { amount = Amount.text(settling.cents); method = iPay && settling.currency == "INR" ? "upi" : "cash" }
            .alert("How much?", isPresented: $typing) {
                TextField("0", text: $typed).keyboardType(.decimalPad)
                Button("Cancel", role: .cancel) {}
                Button("Set") { let c = Amount.cents(typed.replacing(",", with: ".")); if c > 0 { withAnimation(Motion.roll) { amount = Amount.text(c) } } }
            }
    }

    private var form: some View {
        VStack(spacing: 0) {
            HStack(spacing: 6) { face(settling.from); Flow().frame(maxWidth: .infinity).frame(height: 14).padding(.bottom, 26); face(settling.to) }.padding(.horizontal, 24).padding(.top, 8)
            Text(iPay ? "You pay \(store.first(other))" : "\(store.first(other)) pays you").font(.subheadline).foregroundStyle(Color.muted).padding(.top, 18)
            Button { typed = amount; typing = true } label: {
                Text(cents.moneyExact(settling.currency)).font(.system(size: 52, weight: .bold)).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1).foregroundStyle(Color.ink).contentTransition(.numericText(value: Double(cents)))
            }
            .buttonStyle(.row).accessibilityHint("Changes the amount")
            Text(left == 0 ? "Settles everything with \(store.first(other))\(place.map { " in \($0)" } ?? "")" : left > 0 ? "\(left.moneyExact(settling.currency)) will be left" : "\(left.moneyExact(settling.currency)) more than is owed")
                .font(.subheadline.weight(.semibold)).foregroundStyle(left == 0 ? Color.owed : .muted)
            Picker("How it was paid", selection: $method) { Text("UPI").tag("upi"); Text("Cash").tag("cash") }.pickerStyle(.segmented).padding(.vertical, 18).onChange(of: method) { Haptics.tick() }
            if opened { Text("Paid? Record it to mark it settled.").font(.subheadline).foregroundStyle(Color.muted).padding(.bottom, 12) }
            if let upi, method == "upi", !opened {
                Button("Pay \(cents.moneyExact(settling.currency)) with UPI") { pay(upi) }.buttonStyle(.main)
                Button("Already paid? Just record it") { record() }.font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink).frame(minHeight: 48).disabled(saving)
            } else {
                Button(saving ? "Saving…" : "Record \(cents.moneyExact(settling.currency))") { record() }.buttonStyle(.main).disabled(saving)
                if iPay, method == "upi", upi == nil { Text("\(store.first(other)) hasn't added a UPI ID yet.").font(.footnote).foregroundStyle(Color.muted).padding(.top, 10) }
            }
        }
        .multilineTextAlignment(.center).padding(.horizontal, 20).padding(.bottom, 24)
    }
    private func face(_ id: String) -> some View {
        VStack(spacing: 6) { Avatar(id: id, name: store.name(id), size: 64); Text(store.first(id)).font(.subheadline.weight(.semibold)).foregroundStyle(Color.ink).lineLimit(1) }.frame(minWidth: 64)
    }

    private var closing: some View {
        VStack(spacing: 4) {
            BrandCoin(gap: gap, size: 132).scaleEffect(pop ? 1 : gap == 0 ? 1.09 : 1).padding(.vertical, 26)
            Text(left <= 0 ? "All square with \(store.first(other))" : "Recorded").font(.system(.title, weight: .bold)).foregroundStyle(Color.ink)
            Text(left <= 0 ? "Nobody owes anybody here." : "\(left.moneyExact(settling.currency)) still to go.").font(.subheadline).foregroundStyle(Color.muted)
        }
        .multilineTextAlignment(.center).frame(maxWidth: .infinity).padding(.horizontal, 20).padding(.top, 24)
        .transition(.scale(scale: 0.6).combined(with: .opacity))
    }

    private func pay(_ upi: String) {
        var q = URLComponents()
        q.queryItems = [.init(name: "pa", value: upi), .init(name: "pn", value: String(store.name(other).prefix(40))), .init(name: "am", value: String(format: "%.2f", Double(cents) / 100)), .init(name: "cu", value: "INR"), .init(name: "tn", value: "SplitEco settle up")]
        let query = q.percentEncodedQuery ?? ""
        // iPhones don't offer a chooser for upi://, so go to the first app that is here.
        let app = ["gpay://upi/pay?", "phonepe://pay?", "paytmmp://pay?", "upi://pay?"].compactMap { URL(string: $0 + query) }.first { UIApplication.shared.canOpenURL($0) }
        guard let app else { store.say(APIError(code: "no_upi", message: "No UPI app found on this iPhone. Pay another way, then record it here.", status: 1)); return }
        openURL(app)
        withAnimation(Motion.snap) { opened = true }
    }

    private func record() {
        guard !saving, cents > 0 else { return }
        saving = true
        Task {
            do {
                try await store.settle(SettlementBody(groupId: settling.group, fromUserId: settling.from, toUserId: settling.to, currency: settling.currency, amountCents: cents, paymentMethod: method), key: key)
                withAnimation(Motion.menu) { done = true }
                try? await Task.sleep(for: .milliseconds(330))
                withAnimation(Motion.coin) { gap = 0 }
                try? await Task.sleep(for: .milliseconds(Motion.still ? 0 : 280))
                Haptics.success()
                withAnimation(Motion.menu) { pop = true }
                AccessibilityNotification.Announcement("Payment recorded").post()
                try? await Task.sleep(for: .seconds(1.5))
                dismiss()
                await store.refresh()
            } catch {
                saving = false
                if (error as? APIError)?.status ?? 0 >= 400 { key = UUID().uuidString }
                store.say(error)
            }
        }
    }
}

/// Dots running from the one who pays to the one who is paid.
private struct Flow: View {
    var body: some View {
        TimelineView(.animation(paused: Motion.still)) { t in
            Canvas { c, s in
                let now = t.date.timeIntervalSinceReferenceDate
                for i in 0..<4 {
                    let p = Motion.still ? (Double(i) + 0.5) / 4 : ((now / 1.8) + Double(i) / 4).truncatingRemainder(dividingBy: 1)
                    c.fill(Path(ellipseIn: CGRect(x: p * (s.width - 8), y: s.height / 2 - 4, width: 8, height: 8)), with: .color(Color.ink.opacity(sin(p * .pi) * 0.8 + 0.1)))
                }
            }
        }
        .accessibilityHidden(true)
    }
}
