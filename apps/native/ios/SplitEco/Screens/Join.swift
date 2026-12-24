import SwiftUI

/// An invite someone sent: which group it is, and who you join as.
struct JoinGroup: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    var start: String
    @State private var typed = ""
    @State private var found: Found?
    @State private var problem: String?
    @State private var busy = false
    @FocusState private var focus: Bool

    private nonisolated struct Found: Decodable, Equatable, Sendable {
        nonisolated struct G: Decodable, Equatable, Sendable { var id: String; var name: String; var type: GroupType; var memberCount: Int }
        nonisolated struct Who: Decodable, Equatable, Sendable { var userId: String; var displayName: String; var invitedBy: String? }
        var group: G; var alreadyMember: Bool; var claimable: [Who]; var person: Who?; var used: Bool?
    }

    /// A pasted link or a typed code, as the code.
    nonisolated static func code(_ input: String) -> String {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines)
        let inLink = raw.contains("://") ? URLComponents(string: raw)?.queryItems?.first { $0.name == "code" || $0.name == "join" }?.value : nil
        return (inLink ?? raw).lowercased().filter { !$0.isWhitespace && $0 != "-" }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    HStack {
                        TextField("Invite link or code", text: $typed).focused($focus).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.go).onSubmit(look)
                        if typed.isEmpty { PasteButton(payloadType: String.self) { s in if let t = s.first { typed = t; look() } }.labelStyle(.titleOnly).buttonBorderShape(.capsule).tint(Color.action) }
                    }
                    .padding(.leading, 16).padding(.trailing, 8).frame(minHeight: 50).background(Color.raised, in: .rect(cornerRadius: 14, style: .continuous))
                    if let f = found { card(f).transition(.opacity) }
                    else if let problem { Text(problem).foregroundStyle(Color.owe).transition(.opacity) }
                    else { Text("Ask someone in the group to send you its link, or read you the code.").font(.subheadline).foregroundStyle(Color.muted) }
                }
                .multilineTextAlignment(.center).padding(20)
            }
            .background(Color.sheet)
            .navigationTitle("Join a group").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
            .safeAreaInset(edge: .bottom) {
                Button(action: go) { ZStack { Text(label).opacity(busy ? 0 : 1); if busy { ProgressView() } } }
                    .buttonStyle(.main).disabled(busy || (found == nil ? Self.code(typed).isEmpty : found?.used == true)).padding(.horizontal, 20).padding(.vertical, 10)
            }
        }
        .overlay { ToastView() }
        .onChange(of: typed) { if found != nil { withAnimation(Motion.fade) { found = nil } }; problem = nil }
        .onAppear { if start.isEmpty { focus = true } else { typed = start; look() } }
    }

    private var label: String {
        guard let f = found else { return "Find the group" }
        return f.alreadyMember ? "Open group" : "Join as \(f.person?.displayName ?? f.claimable.first?.displayName ?? "yourself")"
    }
    private func card(_ f: Found) -> some View {
        VStack(spacing: 8) {
            GroupTile(type: f.group.type, size: 88).padding(.top, 12)
            Text(f.group.name).font(.title.bold()).foregroundStyle(Color.ink)
            Text(f.group.memberCount == 1 ? "1 person" : "\(f.group.memberCount) people").foregroundStyle(Color.muted)
            Text(note(f)).font(.subheadline).foregroundStyle(Color.ink2).padding(.top, 10)
        }
    }
    private func note(_ f: Found) -> String {
        if f.used == true { return "Someone already used this invite. Ask \(f.person?.invitedBy ?? "the group") for a new one." }
        if f.alreadyMember { return "You're already in this group." }
        if let p = f.person { return "You'll join as \(p.displayName)\(p.invitedBy.map { ", invited by \($0)" } ?? ""). What they paid and owe becomes yours." }
        if let c = f.claimable.first { return "You were added as \(c.displayName) with your email, so you'll join as them." }
        return "You'll join as yourself. If someone added you by name, ask them for your personal invite link instead."
    }
    private func look() {
        let c = Self.code(typed)
        guard !c.isEmpty, !busy else { return }
        busy = true; problem = nil; focus = false
        Task {
            defer { busy = false }
            do { let f: Found = try await store.api.get("/splits/invites/\(c)"); withAnimation(Motion.page) { found = f } }
            catch let e as APIError where e.status == 0 { Haptics.error(); withAnimation(Motion.fade) { problem = e.message } }
            catch { Haptics.error(); withAnimation(Motion.fade) { problem = "That link or code didn't match a group. Check it, or ask for a new one." } }
        }
    }
    private func go() {
        guard let f = found else { return look() }
        busy = true
        Task {
            defer { busy = false }
            do {
                if !f.alreadyMember { let _: API.Empty = try await store.api.send("POST", "/splits/invites/\(Self.code(typed))/join", body: [String: String]()); Haptics.success() }
                await store.refresh()
                dismiss()
                nav.tab = .groups; nav.paths[.groups] = [Route(place: .group(f.group.id), from: "list")]
                if !f.alreadyMember { store.say("You're in \(f.group.name)") }
            } catch { Haptics.error(); store.say(error) }
        }
    }
}
