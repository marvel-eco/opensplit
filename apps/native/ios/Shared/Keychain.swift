import Foundation
import Security

nonisolated enum Keychain {
    private static let base: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "eco.marvel.spliteco.session",
        kSecAttrAccount as String: "token",
    ]
    static var token: String? {
        get {
            var q = base
            q[kSecReturnData as String] = true
            var out: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
            return String(data: d, encoding: .utf8)
        }
        set {
            SecItemDelete(base as CFDictionary)
            guard let newValue else { return }
            var add = base
            add[kSecValueData as String] = Data(newValue.utf8)
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            // In the App Group, where the widget can read it too. A build signed without the group still signs in.
            add[kSecAttrAccessGroup as String] = Standing.group
            if SecItemAdd(add as CFDictionary, nil) != errSecSuccess {
                add[kSecAttrAccessGroup as String] = nil
                SecItemAdd(add as CFDictionary, nil)
            }
        }
    }
}
