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
        CAPPluginMethod(name: "updateWidget", returnType: CAPPluginReturnPromise)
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
