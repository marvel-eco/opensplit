import Foundation
import Testing
@testable import SplitEco

/// apps/native/shared/ready-answers.json, made by the website's tests: the three apps answer alike.
nonisolated struct ReadyAnswersTests {
    private struct Examples: Decodable {
        struct Id: Decodable { var userId: String }
        struct Group: Decodable { var id: String; var name: String; var type: GroupType; var archivedAt: String?; var members: [Id] }
        struct Person: Decodable { var userId: String; var displayName: String }
        struct Spent: Decodable { var id: String; var groupId: String?; var description: String; var category: SplitEco.Category; var createdBy: String; var createdAt: String; var deletedAt: String?; var payers: [Id]; var shares: [Id] }
        struct Reason: Decodable { var kind: String; var at: String?; var description: String?; var category: SplitEco.Category? }
        struct One: Decodable { var groupId: String?; var people: [String]?; var why: Reason }
        struct Answers: Decodable { var category: SplitEco.Category; var answers: [One] }
        struct Often: Decodable { var userId: String; var groups: Int }
        struct Shared: Decodable { var people: [String]; var groups: [String]; var oftenWith: [Often] }
        struct Typed: Decodable { var text: String; var people: [String]; var groups: [String]; var of: [String] }
        struct Says: Decodable { var box: String; var line: String; var save: String }
        struct Named: Decodable { var name: String; var personal: Bool; var size: Int }
        struct Place: Decodable { var group: Named?; var out: [String]?; var people: [String]; var same: Bool?; var says: Says }
        var me: String, groups: [Group], people: [Person], expenses: [Spent], answers: [Answers], shared: [Shared], found: [Typed], samePlaceMs: Double, places: [Place]
    }
    private let all: Examples
    private var me: String { all.me }
    init() throws {
        // On this Mac, beside the project: the simulator reads it straight from there.
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "shared/ready-answers.json")
        all = try JSONDecoder().decode(Examples.self, from: Data(contentsOf: file))
    }
    private func group(_ id: String, _ name: String, _ type: GroupType, _ members: [String], archived: String? = nil) -> SplitGroup {
        SplitGroup(id: id, name: name, type: type, defaultCurrency: "INR", simplifyDebts: true, inviteCode: "", createdBy: me, members: members.map { Member(userId: $0, displayName: "") }, archivedAt: archived)
    }
    private var groups: [SplitGroup] { all.groups.map { group($0.id, $0.name, $0.type, $0.members.map(\.userId), archived: $0.archivedAt) } }
    private var people: [Friend] { all.people.map { Friend(userId: $0.userId, displayName: $0.displayName) } }
    private var expenses: [Expense] {
        all.expenses.map { e in
            Expense(id: e.id, groupId: e.groupId, description: e.description, category: e.category, currency: "INR", amountCents: 100, splitMethod: .equal, paidByUserId: me, expenseDate: "2026-12-01", createdBy: e.createdBy, createdAt: e.createdAt,
                payers: e.payers.map { Payer(userId: $0.userId, paidCents: 100) }, shares: e.shares.map { Share(userId: $0.userId, owedCents: 100) }, deletedAt: e.deletedAt)
        }
    }

    @Test func suggestions() {
        #expect(!all.answers.isEmpty)
        for x in all.answers {
            let want = x.answers.map { a -> Answer in
                let why: Why = switch a.why.kind { case "last": .last(at: a.why.at!); case "before": .before(at: a.why.at!); case "people": .people(a.why.description!, at: a.why.at!); case "category": .usual(a.why.category!); default: .personal }
                return if let g = a.groupId { .group(g, why) } else if let p = a.people { .people(p, why) } else { .personal }
            }
            let got: [Answer] = readyAnswers(expenses, groups: groups, me: me, category: x.category)
            #expect(got == want, "\(x.category)")
        }
    }
    @Test func leavesOutWhatCannotBePicked() {
        let none: [Answer] = readyAnswers([], groups: groups, me: me, category: .food), personal: [Answer] = [.personal]
        #expect(none == personal)
        #expect(!readyAnswers(expenses, groups: groups, me: me, category: .food) { $0 != "ben" }.contains { if case .people = $0 { true } else { false } })
    }
    @Test func groupsTheyShare() {
        #expect(!all.shared.isEmpty)
        for x in all.shared {
            let shared: [String] = sharedGroups(x.people, groups: groups, expenses: expenses, me: me).map(\.id)
            #expect(shared == x.groups, "\(x.people)")
            let often = oftenWith(x.people, groups: groups, me: me, most: 4)
            let who: [String] = often.map(\.id), wanted: [String] = x.oftenWith.map(\.userId), count: [Int] = often.map(\.groups), counted: [Int] = x.oftenWith.map(\.groups)
            #expect(who == wanted, "\(x.people)"); #expect(count == counted, "\(x.people)")
        }
    }
    @Test func typing() {
        #expect(!all.found.isEmpty)
        for x in all.found {
            let f = findAnswers(x.text, people: people, groups: groups, me: me)
            let who: [String] = f.people.map(\.userId), which: [String] = f.groups.map(\.id)
            #expect(who == x.people, "\(x.text)"); #expect(which == x.groups, "\(x.text)"); #expect(f.of == x.of, "\(x.text)")
        }
        let many = (0..<40).map { Friend(userId: "p\($0)", displayName: "Sam \($0)") }, lots = (0..<30).map { group("g\($0)", "Sam's trip \($0)", .trip, [me, "p1"]) }
        let f = findAnswers("sam", people: many, groups: lots, me: me)
        #expect(f.people.count == 3); #expect(f.groups.count == 2); #expect(f.of.isEmpty)
        #expect(findAnswers("jose", people: [Friend(userId: "j", displayName: "José Díaz")], groups: [], me: me).people.count == 1)
    }
    @Test func whereItStarts() {
        #expect(samePlace * 1000 == all.samePlaceMs)
        let then = Date(timeIntervalSince1970: 1000), last = LastSplit(at: then, group: "goa", people: [])
        #expect(startPlace(group: nil, person: nil, last: nil, now: then) == Start())
        #expect(startPlace(group: nil, person: nil, last: last, now: then + samePlace - 1) == Start(group: "goa", same: true))
        #expect(startPlace(group: nil, person: nil, last: last, now: then + samePlace) == Start())
        #expect(startPlace(group: nil, person: nil, last: LastSplit(at: then, group: nil, people: ["asha", "ben"]), now: then + 60) == Start(people: ["asha", "ben"], same: true))
        #expect(startPlace(group: "flat", person: nil, last: last, now: then) == Start(group: "flat")); #expect(startPlace(group: nil, person: "dev", last: last, now: then) == Start(people: ["dev"]))
    }
    @Test func whereItGoes() {
        #expect(!all.places.isEmpty)
        for x in all.places {
            let to = Destination(group: x.group.map { ($0.name, $0.personal, $0.size) }, out: x.out ?? [], people: x.people, same: x.same ?? false), want = Destination(box: x.says.box, line: x.says.line, save: x.says.save)
            #expect(to == want)
        }
    }
}
