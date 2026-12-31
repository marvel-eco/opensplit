import FirebaseAuth
import FirebaseCore
import Foundation

/// What the server says about texted codes: the Firebase project it trusts, or nothing when they are off.
nonisolated struct PhoneMethods: Decodable, Sendable {
    nonisolated struct Sms: Decodable, Sendable { var projectId: String }
    var sms: Sms?
}
/// A number signs its owner in, or has no account yet and needs a name.
nonisolated struct PhoneSignIn: Decodable, Sendable { var status: String; var token: String? }

/// Proves a phone number by a texted code. Firebase sends the text and checks the code; all we keep is the token it hands back, which
/// goes to our server once. Without GoogleService-Info.plist in the build there are no texts.
enum PhoneCodes {
    /// Whether this build and the server share a Firebase project, and the app can be come back to.
    static func on(_ sms: PhoneMethods.Sms?) -> Bool {
        guard Push.shared.ready, let sms, let o = FirebaseApp.app()?.options, o.projectID == sms.projectId else { return false }
        // Firebase stops the app when neither address is in Info.plist, so the button has to stay away then.
        let types = Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]] ?? []
        return comesBack(appId: o.googleAppID, clientId: o.clientID, schemes: types.flatMap { $0["CFBundleURLSchemes"] as? [String] ?? [] })
    }
    nonisolated static func comesBack(appId: String, clientId: String?, schemes: [String]) -> Bool {
        let client = clientId.map { $0.split(separator: ".").reversed().joined(separator: ".") }
        let app = "app-" + appId.replacing(":", with: "-")
        return schemes.contains { $0.caseInsensitiveCompare(app) == .orderedSame || $0 == client }
    }

    /// Text a code to a number. What comes back goes to `prove`, with the code.
    static func send(_ e164: String) async throws -> String {
        Auth.auth().useAppLanguage()
        do { return try await PhoneAuthProvider.provider().verifyPhoneNumber(e164, uiDelegate: nil) } catch { throw plain(error) }
    }
    /// The token that proves the number to our server. Firebase's own session ends here.
    static func prove(_ id: String, code: String) async throws -> String {
        defer { try? Auth.auth().signOut() }
        do {
            let proof = PhoneAuthProvider.provider().credential(withVerificationID: id, verificationCode: code)
            return try await Auth.auth().signIn(with: proof).user.getIDToken()
        } catch { throw plain(error) }
    }

    // What the phone hands to the app, which may be Firebase's.

    static func registered(_ device: Data) { if Push.shared.ready { Auth.auth().setAPNSToken(device, type: .unknown) } }
    static func took(_ info: [AnyHashable: Any]) -> Bool { Push.shared.ready && Auth.auth().canHandleNotification(info) }
    static func took(_ url: URL) -> Bool { Push.shared.ready && Auth.auth().canHandle(url) }

    private static func plain(_ error: Error) -> Error {
        let e = error as NSError
        guard e.domain == "FIRAuthErrorDomain" else { return error }
        // Closed before it was done: not a mistake.
        return e.code == 17058 ? CancellationError() : words(e.code)
    }
    /// Firebase's reasons (AuthErrorCode), in words.
    nonisolated static func words(_ code: Int) -> APIError {
        let text = switch code {
        case 17020: "You're offline. Check your connection and try again."
        case 17010: "Too many codes for now. Try again later."
        case 17041, 17042: "That number can't get a text. Check it and try again."
        case 17043, 17044: "That code isn't right. Check the text and try again."
        case 17051: "That code has expired. Ask for a new one."
        case 17052: "Text messages are used up for today. Use another way to sign in."
        default: "Couldn't text you a code right now. Try again, or use another way to sign in."
        }
        return APIError(code: "sms", message: text, status: 0)
    }
}
