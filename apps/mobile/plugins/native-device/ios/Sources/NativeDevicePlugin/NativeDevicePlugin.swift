import Capacitor
import Contacts
import ContactsUI
import Foundation
import UIKit

/// SplitEco's device features (epic mobile-apps, MB-4, design §2).
///
/// - `haptic`: a Taptic Engine tap; `style` is "tap", "success" or "partial".
/// - `canOpen`: which of the given URL schemes an installed app answers. Only
///   schemes listed under LSApplicationQueriesSchemes in the app's Info.plist
///   can be asked about; any other reports false.
/// - `pickContact`: the system contacts picker. It runs out of process and
///   hands back only the contact the person taps, so no Contacts permission is
///   asked for. Resolves `{ name, phone }`; closing it rejects with "cancelled".
@objc(NativeDevicePlugin)
public class NativeDevicePlugin: CAPPlugin, CAPBridgedPlugin, CNContactPickerDelegate {
    public let identifier = "NativeDevicePlugin"
    public let jsName = "NativeDevice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "haptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "canOpen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickContact", returnType: CAPPluginReturnPromise)
    ]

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
