import Security
import SwiftUI
import WidgetKit

/// SplitEco's home-screen widget (epic mobile-apps, MB-7, design §7).
///
/// It reads, never writes: "Overall, you owe ₹X" in coral or "you are owed ₹X"
/// in teal, worded like the app's Overall line. The app hands it a snapshot in
/// the App Group after each balance change (NativeDevice.updateWidget); every 30
/// minutes the widget also refetches GET …/splits/balances itself with the
/// session NativeAuth keeps in the App Group keychain. Signed out, it says
/// "Sign in to SplitEco". A tap opens the app.

private let appGroup = "group.eco.marvel.spliteco"

struct WidgetLine: Codable, Hashable {
    var text: String
    var tone: String // "owed" | "owe" | "settled"
}

struct Snapshot: Codable {
    var apiBase: String?
    var orgId: String?
    var lines: [WidgetLine]?
    var signedOut: Bool?

    static func load() -> Snapshot? {
        guard let data = UserDefaults(suiteName: appGroup)?.data(forKey: "widgetSnapshot") else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: data)
    }

    func save() {
        if let data = try? JSONEncoder().encode(self) {
            UserDefaults(suiteName: appGroup)?.set(data, forKey: "widgetSnapshot")
        }
    }

    var isSignedOut: Bool { signedOut == true || (lines ?? []).isEmpty }
}

private func sessionToken() -> String? {
    let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "eco.marvel.spliteco.session",
        kSecAttrAccount as String: "token",
        kSecAttrAccessGroup as String: appGroup,
        kSecReturnData as String: true,
        kSecMatchLimit as String: kSecMatchLimitOne
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
    return String(data: data, encoding: .utf8)
}

/// The app's Overall line (lib/native.ts widgetLines), one entry per direction.
func overallLines(_ overall: [[String: Any]]) -> [WidgetLine] {
    func money(_ cents: Int, _ currency: String) -> String {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = currency
        f.minimumFractionDigits = 2
        f.maximumFractionDigits = 2
        return f.string(from: NSNumber(value: Double(cents) / 100)) ?? "\(currency) \(Double(cents) / 100)"
    }
    func join(_ parts: [String]) -> String {
        parts.count == 1 ? parts[0] : parts.dropLast().joined(separator: ", ") + " and " + parts.last!
    }
    var owed: [String] = []
    var owe: [String] = []
    for b in overall {
        let cents = (b["amountCents"] as? NSNumber)?.intValue ?? 0
        if cents == 0 { continue }
        let amount = money(abs(cents), b["currency"] as? String ?? "INR")
        if cents > 0 { owed.append(amount) } else { owe.append(amount) }
    }
    if owed.isEmpty && owe.isEmpty { return [WidgetLine(text: "You are all settled up!", tone: "settled")] }
    var out: [WidgetLine] = []
    if !owed.isEmpty { out.append(WidgetLine(text: "Overall, you are owed " + join(owed), tone: "owed")) }
    if !owe.isEmpty { out.append(WidgetLine(text: "Overall, you owe " + join(owe), tone: "owe")) }
    return out
}

/// A fresh snapshot from the API; nil keeps the one on screen (offline, or nothing to ask).
private func refetch(_ old: Snapshot?) async -> Snapshot? {
    guard let old, !old.isSignedOut, let base = old.apiBase, base.hasPrefix("https://"), let orgId = old.orgId else { return nil }
    // No session in the shared keychain (an app signed in before MB-7): keep what the
    // app last showed. Signing out reaches the widget from the app as { signedOut }.
    guard let token = sessionToken() else { return nil }
    let trimmed = base.hasSuffix("/") ? String(base.dropLast()) : base
    guard let id = orgId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed),
          let url = URL(string: "\(trimmed)/v1/organizations/\(id)/splits/balances") else { return nil }
    var req = URLRequest(url: url, timeoutInterval: 10)
    req.setValue("Bearer \(token)", forHTTPHeaderField: "authorization")
    req.setValue("application/json", forHTTPHeaderField: "accept")
    guard let (data, res) = try? await URLSession.shared.data(for: req), let http = res as? HTTPURLResponse else { return nil }
    if http.statusCode == 401 { return Snapshot(signedOut: true) }
    guard http.statusCode == 200,
          let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
    let payload = body["data"] as? [String: Any] ?? body
    guard let overall = payload["overallBalances"] as? [[String: Any]] else { return nil }
    return Snapshot(apiBase: base, orgId: orgId, lines: overallLines(overall))
}

struct BalanceEntry: TimelineEntry {
    let date: Date
    let snapshot: Snapshot?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> BalanceEntry {
        BalanceEntry(date: Date(), snapshot: Snapshot(lines: [WidgetLine(text: "Overall, you are owed ₹1,250.00", tone: "owed")]))
    }

    func getSnapshot(in context: Context, completion: @escaping (BalanceEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : BalanceEntry(date: Date(), snapshot: Snapshot.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<BalanceEntry>) -> Void) {
        Task {
            var snapshot = Snapshot.load()
            if let fresh = await refetch(snapshot) {
                fresh.save()
                snapshot = fresh
            }
            let next = Date().addingTimeInterval(30 * 60)
            completion(Timeline(entries: [BalanceEntry(date: Date(), snapshot: snapshot)], policy: .after(next)))
        }
    }
}

private extension Color {
    static func tone(_ tone: String, _ scheme: ColorScheme) -> Color {
        let dark = scheme == .dark
        switch tone {
        case "owed": return Color(hex: dark ? 0x4FCFA8 : 0x1A7F63)
        case "owe": return Color(hex: dark ? 0xFF8A5C : 0xC4441A)
        default: return .primary
        }
    }

    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

struct BalanceWidgetView: View {
    let entry: BalanceEntry
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let content = VStack(alignment: .leading, spacing: 6) {
            Text("SplitEco")
                .font(.caption.weight(.bold))
                .foregroundColor(Color(hex: scheme == .dark ? 0x4FCFA8 : 0x1F8A6D))
            if let snapshot = entry.snapshot, !snapshot.isSignedOut {
                ForEach(snapshot.lines ?? [], id: \.self) { line in
                    Text(line.text)
                        .font(family == .systemSmall ? .subheadline.weight(.bold) : .headline)
                        .foregroundColor(.tone(line.tone, scheme))
                        .lineLimit(3)
                        .minimumScaleFactor(0.8)
                }
            } else {
                Text("Sign in to SplitEco")
                    .font(.headline)
                    .foregroundColor(.primary)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .widgetURL(URL(string: "spliteco://widget"))

        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(for: .widget) { Color(.systemBackground) }
        } else {
            content.padding()
        }
    }
}

@main
struct BalanceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BalanceWidget", provider: Provider()) { entry in
            BalanceWidgetView(entry: entry)
        }
        .configurationDisplayName("SplitEco balance")
        .description("Your overall SplitEco balance.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
