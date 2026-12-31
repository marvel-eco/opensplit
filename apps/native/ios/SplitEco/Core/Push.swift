import FirebaseCore
import FirebaseMessaging
import SwiftUI
import UserNotifications

/// Where a tapped notification opens. The server sends the website's own path, such as /orgs?group=…&expense=…
nonisolated enum PushLink: Equatable, Sendable {
    case expense(String, group: String?), group(String), person(String), insights, inbox

    init(_ path: String) {
        let items = URLComponents(string: path)?.queryItems ?? []
        // Only what an ID can look like: these end up in API paths.
        func id(_ name: String) -> String? { items.first { $0.name == name }?.value.flatMap { $0.wholeMatch(of: #/[A-Za-z0-9_\-]{1,80}/#) == nil ? nil : $0 } }
        if let g = id("group") { self = if let e = id("expense") { .expense(e, group: g) } else { .group(g) } }
        else if let e = id("expense") { self = .expense(e, group: nil) }
        else if let p = id("friend") { self = .person(p) }
        else { self = items.contains { $0.name == "insights" } ? .insights : .inbox }
    }
    var group: String? { switch self { case .expense(_, let g): g; case .group(let g): g; case .person, .insights, .inbox: nil } }
}

/// An address the phone hands to the app: an invite, or a page of the website that the app has too.
nonisolated enum Opened: Equatable, Sendable {
    case invite(String), page(PushLink)

    /// Nil when there is nothing in it to open, such as the website's front page or a payment link, which is for people without the app.
    init?(_ url: URL) {
        let web = url.scheme == "https" && ["spliteco.app", "www.spliteco.app"].contains(url.host() ?? "")
        let path = url.path().hasSuffix("/") ? String(url.path().dropLast()) : url.path()
        if web && path == "/join" || url.scheme == "spliteco" && url.host() == "join" {
            let code = JoinGroup.code(url.absoluteString)
            guard !code.isEmpty, !code.contains("://") else { return nil }
            self = .invite(code)
        } else if web, path == "/orgs", case let link = PushLink("?\(url.query(percentEncoded: true) ?? "")"), link != .inbox { self = .page(link) }
        else { return nil }
    }
}

/// Notifications on this phone. Firebase gives the phone an address, the server
/// sends to it, and logging out takes it away. Without GoogleService-Info.plist
/// in the build, all of it stays off and nobody is asked.
@Observable final class Push: NSObject {
    static let shared = Push()
    /// A tapped notification, until the app has opened it.
    var tapped: PushLink?
    private(set) var ready = false
    private(set) var on = false
    /// Turned off for SplitEco in the phone's own settings.
    private(set) var blocked = false
    @ObservationIgnored private var api: API?
    @ObservationIgnored private var sent: String?

    private nonisolated struct Address: Encodable, Sendable { var token: String; var platform = "ios" }
    private var saved: String? { get { UserDefaults.standard.string(forKey: "push.token") } set { UserDefaults.standard.set(newValue, forKey: "push.token") } }
    private var off: Bool { get { UserDefaults.standard.bool(forKey: "push.off") } set { UserDefaults.standard.set(newValue, forKey: "push.off") } }
    private var asked: Bool { get { UserDefaults.standard.bool(forKey: "push.asked") } set { UserDefaults.standard.set(newValue, forKey: "push.asked") } }

    func start() {
        UNUserNotificationCenter.current().delegate = self
        guard !ready, Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil else { return }
        FirebaseApp.configure()
        Messaging.messaging().delegate = self
        ready = true
    }

    /// You are in, or back in the app: ask once, then keep the server's address for this phone right.
    func sync(_ api: API) async {
        self.api = api
        guard ready else { return }
        var status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        if status == .notDetermined, !asked {
            asked = true
            status = await ask() ? .authorized : .denied
        }
        blocked = status == .denied
        let allowed = status == .authorized || status == .provisional
        if allowed, !off { UIApplication.shared.registerForRemoteNotifications(); if saved != nil { on = true } }
        else if saved != nil { await leave() }
    }

    /// The switch in Notifications.
    func turn(on want: Bool, _ api: API) async {
        self.api = api
        off = !want
        guard want else { await leave(); self.api = api; return }
        let status = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        asked = true
        let allowed = status == .notDetermined ? await ask() : status != .denied
        blocked = !allowed
        on = allowed
        if allowed { UIApplication.shared.registerForRemoteNotifications() }
    }

    /// Stop sending to this phone. Dropping Firebase's address too means nothing arrives even if the server can't be told.
    func leave() async {
        let api = api, old = saved
        self.api = nil; sent = nil; saved = nil; on = false
        guard ready, let old else { return }
        if let api { let _: API.Empty? = try? await api.send("DELETE", "/splits/push/native", body: Address(token: old)) }
        try? await Messaging.messaging().deleteToken()
    }
    /// Logging out: the next person on this phone starts fresh.
    func signOut() async { off = false; await leave() }

    private func ask() async -> Bool { (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false }

    func registered(_ device: Data) {
        guard ready else { return }
        Messaging.messaging().apnsToken = device
        Task { await register() }
    }
    private func register() async {
        guard let api, !off, let token = try? await Messaging.messaging().token(), token != sent else { return }
        do {
            if let old = saved, old != token { let _: API.Empty? = try? await api.send("DELETE", "/splits/push/native", body: Address(token: old)) }
            let _: API.Empty = try await api.send("POST", "/splits/push/native", body: Address(token: token))
            // Logged out while that was on its way: the address is already gone.
            guard self.api != nil else { return }
            sent = token; saved = token; on = true
        } catch {} // Tried again the next time the app opens.
    }
}

extension Push: UNUserNotificationCenterDelegate {
    /// Shown even while the app is open; the lists refresh by themselves.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions { [.banner, .list, .sound] }
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        tapped = PushLink(response.notification.request.content.userInfo["url"] as? String ?? "")
    }
}
extension Push: MessagingDelegate {
    nonisolated func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) { Task { @MainActor in if self.saved != nil { await self.register() } } }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool { Push.shared.start(); return true }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) { Push.shared.registered(token); PhoneCodes.registered(token) }
    /// Firebase's own silent message, which shows it that a request for a code came from this app.
    func application(_ application: UIApplication, didReceiveRemoteNotification info: [AnyHashable: Any], fetchCompletionHandler done: @escaping (UIBackgroundFetchResult) -> Void) { _ = PhoneCodes.took(info); done(.noData) }
}
