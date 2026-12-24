import Capacitor
import Contacts
import ContactsUI
import Foundation
import UIKit
import WebKit
import WidgetKit

/// SplitEco's device features (epic mobile-apps, MB-4, design §2).
///
/// - `haptic`: a Taptic Engine tap; `style` is "tap", "success" or "partial".
/// - `canOpen`: which of the given URL schemes an installed app answers. Only
///   schemes listed under LSApplicationQueriesSchemes in the app's Info.plist
///   can be asked about; any other reports false.
/// - `pickContact`: the system contacts picker. It runs out of process and
///   hands back only the contact the person taps, so no Contacts permission is
///   asked for. Resolves `{ name, phone }`; closing it rejects with "cancelled".
/// - `takeSharedImage` (MB-6, design §6): the Share Extension saves a shared
///   image in the App Group folder and opens `spliteco://share`. The plugin hands
///   it to the page once, and fires "sharedImage" whenever the app opens or comes
///   to the front with one waiting.
@objc(NativeDevicePlugin)
public class NativeDevicePlugin: CAPPlugin, CAPBridgedPlugin, CNContactPickerDelegate {
    public let identifier = "NativeDevicePlugin"
    public let jsName = "NativeDevice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "canOpen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickContact", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeSharedImage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateWidget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showTabBar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTabBar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hideTabBar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readContacts", returnType: CAPPluginReturnPromise)
    ]

    /// Shared with the Share Extension (both targets' entitlements).
    static let appGroup = "group.eco.marvel.spliteco"

    public override func load() {
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(announceShare), name: UIApplication.didBecomeActiveNotification, object: nil)
        center.addObserver(self, selector: #selector(announceShare), name: .capacitorOpenURL, object: nil)
    }

    private static func shareFolder() -> URL? {
        FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
            .appendingPathComponent("SharedImage", isDirectory: true)
    }

    @objc private func announceShare() {
        guard let folder = Self.shareFolder(),
              FileManager.default.fileExists(atPath: folder.appendingPathComponent("image").path) else { return }
        notifyListeners("sharedImage", data: [:], retainUntilConsumed: true)
    }

    /// MB-7: keep what the balance widget shows (`{ apiBase, orgId, lines }` or
    /// `{ signedOut }`) in the App Group, and ask WidgetKit to redraw. The widget
    /// refetches from `apiBase` itself every 30 minutes with the session copy
    /// NativeAuth keeps in the App Group keychain.
    @objc func updateWidget(_ call: CAPPluginCall) {
        guard let defaults = UserDefaults(suiteName: Self.appGroup),
              let data = try? JSONSerialization.data(withJSONObject: call.options ?? [:]) else {
            call.reject("The widget's storage is not available")
            return
        }
        defaults.set(data, forKey: "widgetSnapshot")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    @objc func takeSharedImage(_ call: CAPPluginCall) {
        guard let folder = Self.shareFolder() else {
            call.resolve(["data": NSNull()])
            return
        }
        let image = folder.appendingPathComponent("image")
        let meta = folder.appendingPathComponent("meta.json")
        defer {
            try? FileManager.default.removeItem(at: image)
            try? FileManager.default.removeItem(at: meta)
        }
        guard let bytes = try? Data(contentsOf: image) else {
            call.resolve(["data": NSNull()])
            return
        }
        var mimeType = "image/jpeg"
        var name = "shared"
        if let raw = try? Data(contentsOf: meta),
           let info = try? JSONSerialization.jsonObject(with: raw) as? [String: String] {
            mimeType = info["mimeType"] ?? mimeType
            name = info["name"] ?? name
        }
        call.resolve(["data": bytes.base64EncodedString(), "mimeType": mimeType, "name": name])
    }

    private var pendingContactCall: CAPPluginCall?

    @objc func haptic(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "tap"
        DispatchQueue.main.async {
            switch style {
            case "success":
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "partial":
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            default:
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
            call.resolve()
        }
    }

    @objc func canOpen(_ call: CAPPluginCall) {
        let urls = call.getArray("urls", String.self) ?? []
        DispatchQueue.main.async {
            let open = urls.map { raw -> Bool in
                guard let url = URL(string: raw) else { return false }
                return UIApplication.shared.canOpenURL(url)
            }
            call.resolve(["open": open])
        }
    }

    @objc func pickContact(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.reject("No screen to show the contacts picker on")
                return
            }
            if let previous = self.pendingContactCall {
                previous.reject("superseded", "SUPERSEDED")
            }
            self.pendingContactCall = call
            let picker = CNContactPickerViewController()
            picker.delegate = self
            picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
            presenter.present(picker, animated: true)
        }
    }

    public func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) {
        guard let call = pendingContactCall else { return }
        pendingContactCall = nil
        let name = CNContactFormatter.string(from: contact, style: .fullName)
            ?? [contact.givenName, contact.familyName].filter { !$0.isEmpty }.joined(separator: " ")
        let phone = contact.phoneNumbers.first?.value.stringValue
        call.resolve([
            "name": name,
            "phone": phone.map { $0 as Any } ?? NSNull()
        ])
    }

    public func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
        guard let call = pendingContactCall else { return }
        pendingContactCall = nil
        call.reject("cancelled", "CANCELLED")
    }
}

// MARK: - MB-10: the native tab bar

/// The iPhone app's main navigation as system chrome (MB-10): a `UITabBar`
/// with the places (Home, Groups, Activity, Account) across the full width
/// and, floating just above its trailing end, a separate round glass button
/// for the main action (Add). iOS draws both with its Liquid Glass
/// on iOS 26+ and follows the system's settings (Clear/Tinted, Reduce
/// Transparency, Increase Contrast, Dynamic Type). The action is never a tab,
/// so it can't hold the selection. The page stays the only UI behind it: it
/// says which tab is selected, hides the bar while a sheet covers the bottom
/// edge, and gets a `tabSelected` event for each tap (the action's id too).
final class NativeTabBarController: NSObject, UITabBarDelegate {
    weak var plugin: NativeDevicePlugin?
    private var container: UIView?
    private var bar: UITabBar?
    private var actionButton: UIButton?
    private var ids: [String] = []
    private var actionId: String?
    private var selectedId: String?
    private var actionIcon = "plus"
    private var watching: NSKeyValueObservation?

    func show(on view: UIView, page: WKWebView?, tabs: [JSObject], selected: String?, action: JSObject?) -> CGFloat {
        if container == nil {
            make(on: view)
            follow(page)
        }
        guard let bar = bar, let button = actionButton else { return 0 }
        ids = tabs.map { $0["id"] as? String ?? "" }
        bar.items = tabs.enumerated().map { index, tab in
            let icon = tab["icon"] as? String ?? "circle"
            let item = UITabBarItem(
                title: tab["title"] as? String,
                image: UIImage(systemName: icon),
                selectedImage: UIImage(systemName: (tab["selectedIcon"] as? String) ?? icon)
            )
            item.tag = index
            item.accessibilityLabel = (tab["label"] as? String) ?? (tab["title"] as? String)
            return item
        }
        actionId = action?["id"] as? String
        if let action = action {
            actionIcon = action["icon"] as? String ?? "plus"
            button.accessibilityLabel = (action["label"] as? String) ?? (action["title"] as? String)
            button.isHidden = false
        } else {
            button.isHidden = true
        }
        paint()
        select(selected)
        setHidden(false, animated: true)
        view.layoutIfNeeded()
        return container?.frame.height ?? 0
    }

    func select(_ id: String?) {
        guard let bar = bar else { return }
        selectedId = id
        if let id = id, let index = ids.firstIndex(of: id), let items = bar.items, index < items.count {
            bar.selectedItem = items[index]
        } else {
            bar.selectedItem = nil
        }
    }

    func setHidden(_ hidden: Bool, animated: Bool) {
        guard let view = container, view.isHidden != hidden || view.alpha != (hidden ? 0 : 1) else { return }
        if !hidden { view.isHidden = false }
        let change = {
            view.alpha = hidden ? 0 : 1
            view.transform = hidden ? CGAffineTransform(translationX: 0, y: 16) : .identity
        }
        let done: (Bool) -> Void = { _ in if hidden && view.alpha == 0 { view.isHidden = true } }
        if animated && !UIAccessibility.isReduceMotionEnabled {
            UIView.animate(withDuration: 0.22, delay: 0, options: [.beginFromCurrentState, .curveEaseOut], animations: change, completion: done)
        } else {
            change()
            done(true)
        }
    }

    func remove() {
        watching = nil
        container?.removeFromSuperview()
        container = nil
        bar = nil
        actionButton = nil
        ids = []
        selectedId = nil
    }

    // The page keeps its theme-color at its own background, whatever Account →
    // Appearance says, so the bar goes light or dark with the page, not the phone.
    private func follow(_ webView: WKWebView?) {
        watching = webView?.observe(\.themeColor, options: [.initial, .new]) { [weak self] web, _ in
            let color = web.themeColor
            DispatchQueue.main.async { self?.container?.overrideUserInterfaceStyle = Self.style(for: color) }
        }
    }

    private static func style(for page: UIColor?) -> UIUserInterfaceStyle {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0
        guard let page = page, page.getRed(&r, green: &g, blue: &b, alpha: nil) else { return .unspecified }
        return 0.299 * r + 0.587 * g + 0.114 * b < 0.5 ? .dark : .light
    }

    /// OL-20's main colour, as on Android: black on light, off-white on dark.
    private func paint() {
        guard let container = container, let button = actionButton else { return }
        let dark = container.traitCollection.userInterfaceStyle == .dark
        let ink = UIColor(red: 0x14 / 255, green: 0x16 / 255, blue: 0x1A / 255, alpha: 1)
        let main = dark ? UIColor(white: 0xED / 255, alpha: 1) : ink
        let onMain = dark ? ink : UIColor.white
        bar?.tintColor = main
        button.configuration?.baseBackgroundColor = main
        button.configuration?.baseForegroundColor = onMain
        // Glass would tint the symbol white by itself, so it carries its own colour.
        let size = UIImage.SymbolConfiguration(pointSize: 22, weight: .semibold)
        button.configuration?.image = UIImage(systemName: actionIcon, withConfiguration: size)?
            .withTintColor(onMain, renderingMode: .alwaysOriginal)
    }

    private func make(on view: UIView) {
        // A pass-through strip along the bottom: only the bar and the button take touches.
        let container = PassThroughView()
        container.onAppearance = { [weak self] in self?.paint() }
        container.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(container)

        let bar = UITabBar()
        bar.delegate = self
        bar.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(bar)

        let button = UIButton(type: .system)
        if #available(iOS 26.0, *) {
            var config = UIButton.Configuration.prominentGlass()
            config.cornerStyle = .capsule
            button.configuration = config
        } else {
            var config = UIButton.Configuration.filled()
            config.cornerStyle = .capsule
            button.configuration = config
            button.layer.shadowColor = UIColor.black.cgColor
            button.layer.shadowOpacity = 0.18
            button.layer.shadowRadius = 10
            button.layer.shadowOffset = CGSize(width: 0, height: 4)
        }
        button.translatesAutoresizingMaskIntoConstraints = false
        button.addTarget(self, action: #selector(actionTapped), for: .touchUpInside)
        container.addSubview(button)

        let side: CGFloat = 56
        NSLayoutConstraint.activate([
            container.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            container.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            container.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            container.topAnchor.constraint(equalTo: button.topAnchor),

            // The bar keeps the full width for its four places...
            bar.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: container.bottomAnchor),

            // ...and Add floats just above its trailing end.
            button.trailingAnchor.constraint(equalTo: container.safeAreaLayoutGuide.trailingAnchor, constant: -20),
            button.bottomAnchor.constraint(equalTo: bar.topAnchor, constant: -10),
            button.widthAnchor.constraint(equalToConstant: side),
            button.heightAnchor.constraint(equalToConstant: side)
        ])
        self.container = container
        self.bar = bar
        self.actionButton = button
    }

    @objc private func actionTapped() {
        guard let id = actionId else { return }
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        plugin?.tabSelected(id)
    }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard item.tag < ids.count else { return }
        let id = ids[item.tag]
        selectedId = id
        UISelectionFeedbackGenerator().selectionChanged()
        plugin?.tabSelected(id)
    }
}

/// Lets touches through everywhere but its subviews (the bar and the button).
private final class PassThroughView: UIView {
    var onAppearance: (() -> Void)?

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        if traitCollection.userInterfaceStyle != previous?.userInterfaceStyle { onAppearance?() }
    }

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        subviews.contains { !$0.isHidden && $0.alpha > 0.01 && $0.point(inside: convert(point, to: $0), with: event) }
    }
}

extension NativeDevicePlugin {
    private static var tabBars: [ObjectIdentifier: NativeTabBarController] = [:]

    private var tabBarController: NativeTabBarController {
        if let existing = Self.tabBars[ObjectIdentifier(self)] { return existing }
        let made = NativeTabBarController()
        made.plugin = self
        Self.tabBars[ObjectIdentifier(self)] = made
        return made
    }

    func tabSelected(_ id: String) {
        notifyListeners("tabSelected", data: ["id": id])
    }

    /// `{ tabs: [{ id, title, icon (SF Symbol), selectedIcon?, label? }], selected?, action?: { id, icon, label? } }` → `{ height }`.
    @objc func showTabBar(_ call: CAPPluginCall) {
        let tabs = call.getArray("tabs", JSObject.self) ?? []
        let selected = call.getString("selected")
        let action = call.getObject("action")
        DispatchQueue.main.async {
            guard let view = self.bridge?.viewController?.view, !tabs.isEmpty else {
                call.reject("No view to put a tab bar on")
                return
            }
            let height = self.tabBarController.show(on: view, page: self.bridge?.webView, tabs: tabs, selected: selected, action: action)
            call.resolve(["height": height])
        }
    }

    /// `{ selected?, hidden? }`: follow the page's current tab, and step aside for its sheets.
    @objc func setTabBar(_ call: CAPPluginCall) {
        let selected = call.getString("selected")
        let hidden = call.getBool("hidden")
        DispatchQueue.main.async {
            if let selected = selected { self.tabBarController.select(selected) }
            if let hidden = hidden { self.tabBarController.setHidden(hidden, animated: true) }
            call.resolve()
        }
    }

    @objc func hideTabBar(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.tabBarController.remove()
            call.resolve()
        }
    }
}

// MARK: - MB-12: reading contacts

extension NativeDevicePlugin {
    /// Every contact's name and phone numbers, after asking for Contacts
    /// access: `{ permission: "granted" | "limited" | "denied", contacts: [{ name, phones }] }`.
    /// With limited access (iOS 18+) only the contacts the person chose come back.
    /// The page hashes the numbers before anything leaves the phone.
    @objc func readContacts(_ call: CAPPluginCall) {
        let store = CNContactStore()
        store.requestAccess(for: .contacts) { granted, _ in
            let status = CNContactStore.authorizationStatus(for: .contacts)
            var permission = granted ? "granted" : "denied"
            if #available(iOS 18.0, *), status == .limited { permission = "limited" }
            guard granted else {
                call.resolve(["permission": permission, "contacts": []])
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                let keys = [
                    CNContactGivenNameKey, CNContactFamilyNameKey, CNContactOrganizationNameKey, CNContactPhoneNumbersKey
                ] as [CNKeyDescriptor]
                let request = CNContactFetchRequest(keysToFetch: keys)
                request.sortOrder = .userDefault
                var contacts: [[String: Any]] = []
                do {
                    try store.enumerateContacts(with: request) { contact, _ in
                        let phones = contact.phoneNumbers.map { $0.value.stringValue }.filter { !$0.isEmpty }
                        guard !phones.isEmpty else { return }
                        var name = [contact.givenName, contact.familyName].filter { !$0.isEmpty }.joined(separator: " ")
                        if name.isEmpty { name = contact.organizationName }
                        contacts.append(["name": name, "phones": phones])
                    }
                } catch {
                    call.reject("Couldn't read contacts")
                    return
                }
                call.resolve(["permission": permission, "contacts": contacts])
            }
        }
    }
}
