import ContactsUI
import SwiftUI

/// The step after a Splitwise import, for the people in it who aren't on SplitEco yet. Going back skips it: each of them has the same
/// choices in the group's settings.
struct MatchingPage: View {
    @Environment(Store.self) private var store
    @Environment(Navigator.self) private var nav
    var group: String
    /// As they were when the page opened: someone who has joined since keeps their line, and says so.
    @State private var people: [Member] = []

    var body: some View {
        Form {
            Section {
                ForEach(people) { UnjoinedPerson(id: $0.userId, name: $0.displayName, group: group) }
            } header: { Text("Not on SplitEco yet") } footer: {
                Text("Match someone to a friend, or give them a number: whoever signs up or verifies that number becomes them here, with everything they paid and owe. Or send them their own invite link.\n\nYou can also do this later, in the group's settings.")
            }
            .listRowBackground(Color.cell)
        }
        .groupedPage("Who are they?")
        .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done", systemImage: "checkmark") { _ = nav.paths[nav.tab]?.popLast() } } }
        .onAppear { if people.isEmpty { people = store.group(group)?.unjoined ?? [] } }
    }
}
extension SplitGroup {
    /// In the group by name only, with no account behind them.
    var unjoined: [Member] { members.filter { !$0.userId.hasPrefix("usr_") } }
}

/// Someone with no account: who they are on SplitEco, a number they will join with, or their own invite link.
struct UnjoinedPerson: View {
    @Environment(Store.self) private var store
    @Environment(\.dynamicTypeSize) private var size
    var id: String
    var name: String
    var group: String
    @State private var status = "Not joined yet"
    @State private var joined = false
    @State private var busy = false
    @State private var link: URL?
    @State private var chosen: Friend?
    @State private var typing = false
    @State private var number = ""

    var body: some View {
        // Friends with an account who aren't in the group already.
        let inside = Set(store.group(group)?.members.map(\.userId) ?? []), friends = store.people.filter { $0.userId.hasPrefix("usr_") && !inside.contains($0.userId) }.sorted { $0.displayName.localizedStandardCompare($1.displayName) == .orderedAscending }
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 12) {
                Avatar(id: id, name: name, size: 34)
                VStack(alignment: .leading, spacing: 1) {
                    Text(name).foregroundStyle(Color.ink)
                    Text(status).font(.footnote).foregroundStyle(joined ? Color.owed : .muted).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                if busy { ProgressView() } else if joined { Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.owed).accessibilityHidden(true) }
            }
            .accessibilityElement(children: .combine)
            if !joined {
                (size.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(Wrap(gap: 8))) {
                    if !friends.isEmpty { Menu("Friend") { ForEach(friends) { f in Button(f.displayName) { chosen = f } } }.accessibilityLabel("Match \(name) to a friend") }
                    Menu("Number") {
                        Button("Choose from contacts", systemImage: "person.crop.circle") { NumberPicker.show { bind($0) } }
                        Button("Type a number", systemImage: "phone") { number = ""; typing = true }
                    }
                    .accessibilityLabel("Give \(name) a number")
                    if let link { ShareLink(item: link, message: Text("Join as \(name) on SplitEco")) { Text("Invite link") }.accessibilityLabel("Send \(name) an invite link") }
                }
                .buttonStyle(.quiet).disabled(busy).padding(.leading, 46)
            }
        }
        .padding(.vertical, 4)
        .task { if link == nil { link = try? await store.personalInvite(id, in: group) } }
        .alert("\(name)'s mobile number", isPresented: $typing) {
            TextField("98765 43210", text: $number).keyboardType(.phonePad)
            Button("Cancel", role: .cancel) {}
            Button("Save") { bind(number) }
        } message: { Text("They join as \(name) when they sign up or verify it.") }
        .confirmationDialog("Match \(name) to \(chosen?.displayName ?? "")?", isPresented: Binding { chosen != nil } set: { if !$0 { chosen = nil } }, titleVisibility: .visible, presenting: chosen) { f in
            Button("Match them") { work { try await store.match(id, to: f.userId, in: group); joined = true; status = "Joined as \(f.displayName)" } }
        } message: { f in Text("Everything \(name) paid and owes in this group becomes \(f.displayName)'s. You can't undo this.") }
    }

    private func bind(_ typed: String) {
        guard let e164 = Phone.e164(typed) else { store.say("Enter a mobile number, like 98765 43210 or +44 7700 900123."); return }
        work {
            let r = try await store.give(id, number: e164, in: group)
            joined = r.status == "joined"
            status = joined ? "Joined: they already use SplitEco with that number" : "Joins when \(r.phone ?? "that number") signs up or verifies it"
        }
    }
    private func work(_ run: @escaping () async throws -> Void) {
        busy = true
        Task { defer { busy = false }; do { try await run(); Haptics.success() } catch { store.say(error) } }
    }
}

/// The system's own contact picker. It hands over the one number you tap, so SplitEco needs no access to your contacts.
@MainActor private final class NumberPicker: NSObject, CNContactPickerDelegate {
    private static var now: NumberPicker?
    private let done: (String) -> Void
    private init(_ done: @escaping (String) -> Void) { self.done = done }

    static func show(_ done: @escaping (String) -> Void) {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        guard var top = window?.rootViewController else { return }
        while let next = top.presentedViewController { top = next }
        let d = NumberPicker(done), p = CNContactPickerViewController()
        p.displayedPropertyKeys = [CNContactPhoneNumbersKey]
        p.predicateForEnablingContact = NSPredicate(format: "phoneNumbers.@count > 0")
        // One number is taken at a tap; with several it opens the contact to choose.
        p.predicateForSelectionOfContact = NSPredicate(format: "phoneNumbers.@count == 1")
        p.delegate = d; now = d
        top.present(p, animated: true)
    }
    private func finish(_ n: CNPhoneNumber?) { Self.now = nil; if let n { done(n.stringValue) } }
    func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) { finish(contact.phoneNumbers.first?.value) }
    func contactPicker(_ picker: CNContactPickerViewController, didSelect property: CNContactProperty) { finish(property.value as? CNPhoneNumber) }
    func contactPickerDidCancel(_ picker: CNContactPickerViewController) { finish(nil) }
}
