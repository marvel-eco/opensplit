import Capacitor
import Contacts
import ContactsUI
import Foundation
import UIKit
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
        CAPPluginMethod(name: "hideTabBar", returnType: CAPPluginReturnPromise)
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

/// A system `UITabBar` over the web view's bottom edge, so the iPhone app's
/// main navigation is real iOS chrome: Liquid Glass on iOS 26+, following the
/// system's own settings (Clear/Tinted, Reduce Transparency, Increase Contrast,
/// Dynamic Type). The page stays the only UI behind it: it says which tabs to
/// show and which is selected, hides the bar while a sheet covers it, and gets
/// a `tabSelected` event for each tap. Tabs whose id is in `actions` (Add) fire
/// the event but never stay selected.
final class NativeTabBarController: NSObject, UITabBarDelegate {
    weak var plugin: NativeDevicePlugin?
    private var bar: UITabBar?
    private var ids: [String] = []
    private var actions: Set<String> = []
    private var selectedId: String?

    func show(on view: UIView, tabs: [JSObject], selected: String?, actions: [String]) -> CGFloat {
        let bar = self.bar ?? make(on: view)
        ids = tabs.map { $0["id"] as? String ?? "" }
        self.actions = Set(actions)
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
        select(selected)
        setHidden(false, animated: true)
        view.layoutIfNeeded()
        return bar.frame.height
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
        guard let bar = bar, bar.isHidden != hidden || bar.alpha != (hidden ? 0 : 1) else { return }
        if !hidden { bar.isHidden = false }
        let change = {
            bar.alpha = hidden ? 0 : 1
            bar.transform = hidden ? CGAffineTransform(translationX: 0, y: 16) : .identity
        }
        let done: (Bool) -> Void = { _ in if hidden && bar.alpha == 0 { bar.isHidden = true } }
        if animated && !UIAccessibility.isReduceMotionEnabled {
            UIView.animate(withDuration: 0.22, delay: 0, options: [.beginFromCurrentState, .curveEaseOut], animations: change, completion: done)
        } else {
            change()
            done(true)
        }
    }

    func remove() {
        bar?.removeFromSuperview()
        bar = nil
        ids = []
        selectedId = nil
    }

    private func make(on view: UIView) -> UITabBar {
        let bar = UITabBar()
        bar.delegate = self
        bar.tintColor = UIColor(red: 0x1F / 255, green: 0x8A / 255, blue: 0x6D / 255, alpha: 1)
        bar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        self.bar = bar
        return bar
    }

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard item.tag < ids.count else { return }
        let id = ids[item.tag]
        if actions.contains(id) {
            select(selectedId) // an action, not a place: keep the current tab lit
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        } else {
            selectedId = id
            UISelectionFeedbackGenerator().selectionChanged()
        }
        plugin?.tabSelected(id)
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

    /// `{ tabs: [{ id, title, icon (SF Symbol), selectedIcon?, label? }], selected?, actions? }` → `{ height }`.
    @objc func showTabBar(_ call: CAPPluginCall) {
        let tabs = call.getArray("tabs", JSObject.self) ?? []
        let selected = call.getString("selected")
        let actions = call.getArray("actions", String.self) ?? []
        DispatchQueue.main.async {
            guard let view = self.bridge?.viewController?.view, !tabs.isEmpty else {
                call.reject("No view to put a tab bar on")
                return
            }
            let height = self.tabBarController.show(on: view, tabs: tabs, selected: selected, actions: actions)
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
