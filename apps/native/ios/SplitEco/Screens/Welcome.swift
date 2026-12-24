import AuthenticationServices
import CryptoKit
import SwiftUI

/// Sign-in as one continuous surface: the coin parts to welcome you, steps
/// aside while you type, and closes when you are in.
struct Welcome: View {
    enum Step { case hello, email, code }
    @Environment(Store.self) private var store
    @Environment(\.accessibilityReduceMotion) private var still
    @Environment(\.webAuthenticationSession) private var browser
    @State private var step = Step.hello
    @State private var gap = 0.0
    @State private var landed = false
    @State private var email = ""
    @State private var code = ""
    @State private var challenge = ""
    @State private var hint = ""
    @State private var busy = false
    @State private var problem: String?
    @State private var shake = 0
    @State private var google = false
    @FocusState private var focus: Step?

    private nonisolated struct Start: Decodable, Sendable { nonisolated struct Delivery: Decodable, Sendable { var emailHint: String; var code: String? }; var challengeId: String; var delivery: Delivery }
    private nonisolated struct Done: Decodable, Sendable { var token: String }
    private nonisolated struct Providers: Decodable, Sendable { nonisolated struct P: Decodable, Sendable { var id: String }; var providers: [P] }

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            BrandCoin(gap: gap, size: step == .hello ? 132 : 56)
                .scaleEffect(landed ? 1 : 0.7)
                .padding(.bottom, step == .hello ? 28 : 18)
            words
            fields.padding(.top, 24)
            Spacer(minLength: 0)
            if step == .hello { Spacer(minLength: 0) }
            buttons
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 12)
        .frame(maxWidth: 520)
        .overlay(alignment: .topLeading) {
            if step != .hello {
                Button { go(step == .code ? .email : .hello) } label: { Image(systemName: "chevron.left").font(.headline).frame(width: 44, height: 44) }
                    .buttonStyle(.plain).glassy(.circle)
                    .padding(.leading, 16).accessibilityLabel("Back").transition(.opacity)
            }
        }
        .task {
            withAnimation(still ? nil : Motion.coin) { landed = true }
            try? await Task.sleep(for: .milliseconds(420))

            withAnimation(still ? nil : Motion.coin) { gap = 1 }
            if let p: Providers = try? await store.api.get("/v1/auth/oauth/providers") {
                withAnimation(Motion.page) { google = p.providers.contains { $0.id == "google" } }
            }
        }
    }

    private var words: some View {
        VStack(spacing: 8) {
            Text(step == .hello ? "Split it, and move on" : step == .email ? "What's your email?" : "Enter your code")
                .font(step == .hello ? .largeTitle.bold() : .title2.bold())
                .foregroundStyle(Color.ink)
            Text(step == .hello ? "Share what you spend with friends. SplitEco keeps count of who owes whom." : step == .email ? "We'll send you a six-digit code. No password." : "It's on its way to \(hint).")
                .foregroundStyle(Color.muted)
        }
        .multilineTextAlignment(.center)
        .contentTransition(.opacity)
    }

    @ViewBuilder private var fields: some View {
        VStack(spacing: 12) {
            if step == .email {
                TextField("you@example.com", text: $email)
                    .keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .submitLabel(.continue).onSubmit { Task { await sendCode() } }
                    .focused($focus, equals: .email)
                    .font(.title3).multilineTextAlignment(.center)
                    .frame(minHeight: 56).background(Color.card, in: .rect(cornerRadius: 18, style: .continuous))
                    .transition(.blurReplace)
            }
            if step == .code { CodeField(code: $code, focus: $focus).transition(.blurReplace) }
            if let problem { Text(problem).font(.subheadline).foregroundStyle(Color.owe).multilineTextAlignment(.center).transition(.opacity) }
        }
        .modifier(Shake(times: CGFloat(shake)))
        .onChange(of: code) { if code.count == 6, !busy { Task { await finish() } } }
    }

    private var buttons: some View {
        VStack(spacing: 12) {
            if step == .hello, google {
                Button { Task { await withGoogle() } } label: { Text("Continue with Google") }.buttonStyle(.main).transition(.move(edge: .bottom).combined(with: .opacity))
            }
            Button {

                switch step { case .hello: go(.email); case .email: Task { await sendCode() }; case .code: Task { await finish() } }
            } label: {
                ZStack {
                    Text(step == .hello ? "Continue with email" : step == .email ? "Send code" : "Sign in").opacity(busy ? 0 : 1)
                    if busy { ProgressView().tint(Color.muted) }
                }
                .contentTransition(.opacity)
            }
            .buttonStyle(.main)
            .disabled(busy || step == .email && !email.contains("@") || step == .code && code.count < 6)
        }
    }

    private func go(_ s: Step) {
        withAnimation(still ? .easeOut(duration: 0.2) : Motion.page) { step = s; problem = nil; if s != .code { code = "" } }
        focus = s == .hello ? nil : s
    }
    private func fail(_ e: Error) {
        Haptics.error()
        withAnimation(Motion.snap) { problem = (e as? APIError)?.message ?? "Something went wrong. Try again." }
        if !still { withAnimation(.linear(duration: 0.35)) { shake += 1 } }
    }

    private func sendCode() async {
        guard !busy, email.contains("@") else { return }
        busy = true; defer { busy = false }
        do {
            let r: Start = try await store.api.send("POST", "/v1/auth/login/start", body: ["email": email.trimmingCharacters(in: .whitespaces)])
            challenge = r.challengeId; hint = r.delivery.emailHint
            go(.code)
            #if DEBUG
            // A local or stage server answers with the code itself.
            if let c = r.delivery.code { try? await Task.sleep(for: .milliseconds(700)); code = c }
            #endif
        } catch { fail(error) }
    }
    private func finish() async {
        guard !busy else { return }
        busy = true; defer { busy = false }
        do {
            let r: Done = try await store.api.send("POST", "/v1/auth/login/complete", body: ["challengeId": challenge, "code": code])
            await enter(r.token)
        } catch { fail(error); code = "" }
    }
    private func enter(_ token: String) async {
        focus = nil
        withAnimation(still ? nil : Motion.coin) { gap = 0 }
        Haptics.success()
        do { try await store.signedIn(token: token) } catch { fail(error); withAnimation { gap = 1 } }
    }

    /// PKCE through the system browser sheet, then a single-use code for the session (mobile-apps design §3).
    private func withGoogle() async {
        func b64(_ d: Data) -> String { d.base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "") }
        let verifier = b64(Data((0..<48).map { _ in UInt8.random(in: 0...255) }))
        let hash = b64(Data(SHA256.hash(data: Data(verifier.utf8))))
        var u = URLComponents(url: store.api.base.appending(path: "/v1/auth/oauth/google/start"), resolvingAgainstBaseURL: false)!
        u.queryItems = [.init(name: "return_to", value: "https://spliteco.app/auth/callback"), .init(name: "native", value: "1"), .init(name: "challenge", value: hash)]
        do {
            let back = try await browser.authenticate(using: u.url!, callbackURLScheme: "spliteco")
            let items = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems ?? []
            guard let c = items.first(where: { $0.name == "code" })?.value else { throw APIError(code: "oauth", message: "Google sign-in didn't finish. Try again.", status: 0) }
            busy = true; defer { busy = false }
            let r: Done = try await store.api.send("POST", "/v1/auth/native/exchange", body: ["code": c, "verifier": verifier])
            await enter(r.token)
        } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {} catch { fail(error) }
    }
}

nonisolated struct Shake: GeometryEffect {
    var times: CGFloat
    var animatableData: CGFloat { get { times } set { times = newValue } }
    func effectValue(size: CGSize) -> ProjectionTransform { .init(CGAffineTransform(translationX: 9 * sin(times * .pi * 4), y: 0)) }
}

/// Six boxes over one real text field, so paste and the keyboard's own code suggestion both work.
private struct CodeField: View {
    @Binding var code: String
    var focus: FocusState<Welcome.Step?>.Binding
    var body: some View {
        ZStack {
            TextField("", text: Binding { code } set: { v in
                let d = String(v.filter(\.isNumber).prefix(6))
                if d != code { Haptics.key(); code = d }
            })
            .keyboardType(.numberPad).textContentType(.oneTimeCode).focused(focus, equals: .code)
            .foregroundStyle(.clear).tint(.clear).accessibilityLabel("Six-digit code")
            HStack(spacing: 8) {
                ForEach(0..<6, id: \.self) { i in
                    let digit = i < code.count ? String(Array(code)[i]) : ""
                    Text(digit).font(.title.weight(.semibold)).monospacedDigit().foregroundStyle(Color.ink)
                        .frame(maxWidth: 52, minHeight: 60).frame(maxWidth: .infinity)
                        .background(Color.card, in: .rect(cornerRadius: 14, style: .continuous))
                        .overlay { RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.ink, lineWidth: i == code.count ? 2 : 0) }
                        .scaleEffect(digit.isEmpty ? 1 : 1.04)
                        .contentTransition(.numericText())
                }
            }
            .animation(Motion.snap, value: code)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        .frame(height: 62)
    }
}
