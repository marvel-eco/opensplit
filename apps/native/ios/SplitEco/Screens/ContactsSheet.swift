import Contacts
import ContactsUI
import SwiftUI

/// People from the phone's contacts: those on SplitEco first, everyone else added by name.
struct ContactsSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    /// One tap picks someone and closes.
    var once = false
    var has: (ContactPick) -> Bool = { _ in false }
    var pick: (ContactPick) -> Void

    private enum Step { case ask, reading, refused, failed, ready }
    @State private var step = Step.ask
    @State private var limited = false
    @State private var choosing = false
    @State private var text = ""
    @Environment(\.scenePhase) private var phase

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .ask:
                    note("Find friends from your contacts", "SplitEco reads the phone numbers in your contacts, scrambles them on your phone, and sends the scrambled numbers to our server to check who is already on SplitEco. Your contacts are not stored.") { Button("Continue") { load(ask: true) } }
                case .reading: ProgressView("Checking your contacts").frame(maxWidth: .infinity, maxHeight: .infinity)
                case .refused:
                    note("SplitEco can't see your contacts", "Allow Contacts for SplitEco in Settings, or add people by name instead.") { Link("Open Settings", destination: URL(string: UIApplication.openSettingsURLString)!) }
                case .failed: note("Couldn't check your contacts", "Check your connection, then try again.") { Button("Try again") { load(ask: false) } }
                case .ready: list
                }
            }
            .background(Color.grouped)
            .navigationTitle("From your contacts").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if once { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
                else { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { dismiss() } } }
            }
        }
        .overlay { ToastView() }
        .contactAccessPicker(isPresented: $choosing) { ids in if !ids.isEmpty { store.contacts = nil; load(ask: false) } }
        // Asked before: straight to the list. Coming back from Settings looks again.
        .task(id: phase) { if phase == .active, step == .ask || step == .refused { load(ask: false) } }
    }

    private func note(_ title: String, _ text: String, @ViewBuilder action: () -> some View) -> some View {
        ScrollView {
            VStack(spacing: 10) {
                Image(systemName: "person.crop.rectangle.stack.fill").font(.system(size: 44)).foregroundStyle(Color.ink).padding(.bottom, 10).accessibilityHidden(true)
                Text(title).font(.title3.weight(.semibold)).foregroundStyle(Color.ink)
                Text(text).font(.subheadline).foregroundStyle(Color.muted)
                action().buttonStyle(.main).padding(.top, 14)
            }
            .multilineTextAlignment(.center).padding(.horizontal, 28).padding(.vertical, 48).frame(maxWidth: .infinity)
        }
    }

    private var list: some View {
        let q = text.trimmingCharacters(in: .whitespaces), digits = q.filter(\.isNumber)
        func hit(_ c: ContactPick) -> Bool { q.isEmpty || c.name.localizedStandardContains(q) || c.contact.localizedStandardContains(q) || (digits.count > 2 && c.number.contains(digits)) }
        let on = (store.contacts?.onSplitEco ?? []).filter(hit), others = (store.contacts?.others ?? []).filter(hit).map(store.known)
        return List {
            if !on.isEmpty { Section("On SplitEco") { ForEach(on) { c in row(c, c.contact == c.name ? c.number : "\(c.contact) in your contacts") } }.listRowBackground(Color.cell) }
            if !others.isEmpty {
                Section { ForEach(others) { c in row(c, c.number) } } header: { Text("Other contacts") } footer: { Text("They're added by name. You can send them an invite from the group's settings.") }.listRowBackground(Color.cell)
            }
            if on.isEmpty, others.isEmpty {
                ContentUnavailableView(q.isEmpty ? "No contacts with a phone number" : "Nobody matches \u{201c}\(q)\u{201d}", systemImage: "person.crop.circle.badge.questionmark").listRowBackground(Color.clear)
            }
            if limited, q.isEmpty {
                Section { Button("Choose more contacts") { choosing = true }.foregroundStyle(Color.ink) } footer: { Text("SplitEco can see only the contacts you chose.") }.listRowBackground(Color.cell)
            }
        }
        .scrollContentBackground(.hidden)
        .searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always), prompt: "Name or number")
    }

    private func row(_ c: ContactPick, _ detail: String) -> some View {
        let on = has(c)
        return Button {
            Haptics.tick()
            withAnimation(Motion.snap) { pick(c) }
            if once { dismiss() }
        } label: {
            HStack(spacing: 12) {
                Avatar(id: c.userId ?? c.name, name: c.name, url: c.avatarUrl, size: 38)
                VStack(alignment: .leading, spacing: 1) {
                    Text(c.name).foregroundStyle(Color.ink)
                    Text(detail).font(.footnote).foregroundStyle(Color.muted)
                }
                .lineLimit(1)
                Spacer(minLength: 0)
                if !once { Image(systemName: on ? "checkmark.circle.fill" : "circle").font(.title2).foregroundStyle(on ? Color.action : .line).contentTransition(.symbolEffect(.replace)) }
            }
            .frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.row).accessibilityAddTraits(on ? .isSelected : [])
    }

    private func load(ask: Bool) {
        let now = CNContactStore.authorizationStatus(for: .contacts)
        if now == .notDetermined, !ask { return }
        if now == .denied || now == .restricted { step = .refused; return }
        if now != .notDetermined, store.contacts != nil { limited = now == .limited; step = .ready; return }
        step = .reading
        Task {
            guard (try? await CNContactStore().requestAccess(for: .contacts)) == true else { step = .refused; return }
            limited = CNContactStore.authorizationStatus(for: .contacts) == .limited
            do { try await store.findContacts(); withAnimation(Motion.fade) { step = .ready } } catch { step = .failed }
        }
    }
}
