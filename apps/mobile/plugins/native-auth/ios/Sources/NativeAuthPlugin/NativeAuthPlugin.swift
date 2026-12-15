import AuthenticationServices
import Capacitor
import Foundation
import Security

/// SplitEco's sign-in bridge (epic mobile-apps, MB-3, design §3).
///
/// - `signIn`: runs the OAuth start URL in ASWebAuthenticationSession (the
///   system sheet Google accepts) and resolves with the `spliteco://` URL the
///   server returns to. Closing the sheet rejects with "cancelled".
/// - `setToken` / `getToken`: a Keychain copy of the session, so clearing the
///   web view's storage does not sign the person out.
@objc(NativeAuthPlugin)
public class NativeAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "NativeAuthPlugin"
    public let jsName = "NativeAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getToken", returnType: CAPPluginReturnPromise)
    ]

    private static let callbackScheme = "spliteco"
    private static let keychainService = "eco.marvel.spliteco.session"
    private static let keychainAccount = "token"
    /// The App Group, used as a keychain access group (both targets' entitlements).
    private static let sharedAccessGroup = "group.eco.marvel.spliteco"
    private var session: ASWebAuthenticationSession?

    @objc func signIn(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.scheme == "https" else {
            call.reject("An https start URL is required")
            return
        }
        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: Self.callbackScheme) { [weak self] callback, error in
                self?.session = nil
                if let callback = callback {
                    call.resolve(["url": callback.absoluteString])
                } else if let err = error as? ASWebAuthenticationSessionError, err.code == .canceledLogin {
                    call.reject("cancelled", "CANCELLED")
                } else {
                    call.reject(error?.localizedDescription ?? "Sign-in failed")
                }
            }
            session.presentationContextProvider = self
            // Share Safari's cookies, so someone already signed in to Google
            // is not asked again.
            session.prefersEphemeralWebBrowserSession = false
            self.session = session
            if !session.start() {
                self.session = nil
                call.reject("Could not open the sign-in sheet")
            }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.webView?.window ?? ASPresentationAnchor()
    }

    @objc func setToken(_ call: CAPPluginCall) {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: Self.keychainService,
            kSecAttrAccount as String: Self.keychainAccount
        ]
        SecItemDelete(base as CFDictionary)
        if let token = call.getString("token"), !token.isEmpty {
            var add = base
            add[kSecValueData as String] = Data(token.utf8)
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            // MB-7: in the App Group's keychain, so the balance widget can read it too.
            add[kSecAttrAccessGroup as String] = Self.sharedAccessGroup
            var status = SecItemAdd(add as CFDictionary, nil)
            if status == errSecMissingEntitlement {
                add.removeValue(forKey: kSecAttrAccessGroup as String)
                status = SecItemAdd(add as CFDictionary, nil)
            }
            if status != errSecSuccess {
                call.reject("Keychain write failed (\(status))")
                return
            }
        }
        call.resolve()
    }

    @objc func getToken(_ call: CAPPluginCall) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: Self.keychainService,
            kSecAttrAccount as String: Self.keychainAccount,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var item: CFTypeRef?
        if SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
           let data = item as? Data, let token = String(data: data, encoding: .utf8) {
            call.resolve(["token": token])
        } else {
            call.resolve(["token": NSNull()])
        }
    }
}
