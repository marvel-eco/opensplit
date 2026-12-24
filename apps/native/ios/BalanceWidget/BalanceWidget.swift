import SwiftUI
import WidgetKit

/// Your overall balance on the home screen. It reads, never writes: the app
/// leaves it the latest figures after every change, and every 30 minutes it asks
/// the server itself. The kind is the released app's, so a widget already on
/// someone's home screen carries on.
@main
struct BalanceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BalanceWidget", provider: Provider()) { BalanceView(standing: $0.standing) }
            .configurationDisplayName("Balance")
            .description("What you owe and are owed overall.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}

nonisolated struct Entry: TimelineEntry, Sendable { var date = Date.now; var standing: Standing? }

nonisolated struct Provider: TimelineProvider {
    private static let sample = Standing(balances: [Money(currency: "INR", amountCents: 125_000)], currency: "INR", org: "")

    func placeholder(in context: Context) -> Entry { Entry(standing: Self.sample) }
    func getSnapshot(in context: Context, completion: @escaping @Sendable (Entry) -> Void) {
        completion(Entry(standing: context.isPreview ? Self.sample : Standing.saved))
    }
    func getTimeline(in context: Context, completion: @escaping @Sendable (Timeline<Entry>) -> Void) {
        Task {
            let standing = await latest()
            completion(Timeline(entries: [Entry(standing: standing)], policy: .after(.now.addingTimeInterval(30 * 60))))
        }
    }

    private struct Answer: Decodable, Sendable { var overallBalances: [Money] }
    private func latest() async -> Standing? {
        // Nothing saved means signed out. What the app has only just left needs no second look.
        guard var s = Standing.saved, abs(s.savedAt.timeIntervalSinceNow) > 60, let token = Keychain.token else { return Standing.saved }
        let api = API()
        await api.use(token: token, org: s.org)
        do {
            let answer: Answer = try await api.get("/splits/balances")
            // Signed out, or changed by the app, while this was on its way: that wins.
            guard Standing.saved == s else { return Standing.saved }
            s.balances = answer.overallBalances
            s.savedAt = .now
            Standing.saved = s
        } catch let e as APIError where e.status == 401 {
            Standing.saved = nil
        } catch {}
        return Standing.saved
    }
}

struct BalanceView: View {
    var standing: Standing?
    @Environment(\.widgetFamily) private var family

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            BrandCoin(size: 30)
            Spacer(minLength: 8)
            if let standing {
                let lines = standing.lines
                if let first = lines.first {
                    Text(first.label).font(.subheadline).foregroundStyle(Color.muted)
                    Text(first.amount).font(family == .systemSmall ? .title2 : .largeTitle).fontWeight(.semibold).monospacedDigit()
                        .foregroundStyle(Color.money(first.cents)).lineLimit(1).minimumScaleFactor(0.5).widgetAccentable().privacySensitive()
                    ForEach(lines.dropFirst().prefix(1), id: \.self) { l in
                        Text("\(l.label) \(Text(l.amount).foregroundStyle(Color.money(l.cents)))").font(.footnote).foregroundStyle(Color.muted)
                            .lineLimit(1).minimumScaleFactor(0.7).padding(.top, 2).privacySensitive()
                    }
                } else {
                    Text("You're all settled up").font(.headline).foregroundStyle(Color.ink).privacySensitive()
                }
            } else {
                Text("Sign in to see your balance").font(.headline).foregroundStyle(Color.ink)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .containerBackground(Color.page, for: .widget)
    }
}
