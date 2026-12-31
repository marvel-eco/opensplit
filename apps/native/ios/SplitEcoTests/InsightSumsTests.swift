import Foundation
import Testing
@testable import SplitEco

/// apps/native/shared/insights.json, made with the website's own sums.
nonisolated struct InsightSumsTests {
    private struct Shared: Decodable {
        struct Spent: Decodable { var id: String; var groupId: String?; var category: SplitEco.Category; var currency: String; var amountCents: Int; var expenseDate: String; var createdAt: String; var payers: [Payer]; var shares: [Share] }
        struct Query: Decodable { var range: String; var currency: String; var personal: Bool; var groupId: String?; var category: SplitEco.Category?; var personId: String?; var basis: String? }
        struct Before: Decodable { var start: String; var end: String; var total: Int }
        struct Sums: Decodable {
            var window: DaySpan, allCount: Int, total: Int, count: Int, firstDay: String?
            var categories: [Insights.CategoryTotal], previous: Before?, groups: [Insights.GroupTotal], people: [Insights.PersonTotal]
        }
        struct Column: Decodable { var from: String; var to: String; var cents: Int; var count: Int }
        struct Large: Decodable { var id: String; var cents: Int }
        struct Case: Decodable { var query: Query; var loadedFrom: String?; var figures: Sums; var columns: [Column]; var largest: [Large] }
        var personal: String, today: String, expenses: [Spent], cases: [Case]
    }
    private let all: Shared
    private let expenses: [Expense]
    private let today: Date
    init() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().appending(path: "shared/insights.json")
        all = try JSONDecoder().decode(Shared.self, from: Data(contentsOf: file))
        today = Day.date(all.today)
        expenses = all.expenses.map { x in
            Expense(id: x.id, groupId: x.groupId, description: x.id, category: x.category, currency: x.currency, amountCents: x.amountCents, splitMethod: .equal, paidByUserId: "me", expenseDate: x.expenseDate, createdBy: "me", createdAt: x.createdAt, payers: x.payers, shares: x.shares)
        }
    }

    @Test func whatTheWebsiteAddsUp() throws {
        #expect(all.cases.count >= 12)
        for (n, c) in all.cases.enumerated() {
            let q = c.query, range = try #require(SpendRange(rawValue: q.range))
            let asked = SpendQuestion(range: range, currency: q.currency, personal: q.personal, by: SpendFilters(group: q.groupId, person: q.personId, category: q.category, whole: q.basis == "total"))
            let f = figures(expenses, me: "me", asked, personal: all.personal, loadedFrom: c.loadedFrom, today: today), want = c.figures
            #expect(f.span == want.window, "\(n)"); #expect(f.allCount == want.allCount, "\(n)"); #expect(f.total == want.total, "\(n)"); #expect(f.count == want.count, "\(n)"); #expect(f.firstDay == want.firstDay, "\(n)")
            let categories: [Tally<SplitEco.Category>] = want.categories.map { Tally(key: $0.category, cents: $0.cents, count: $0.count) }
            let groups: [Tally<String?>] = want.groups.map { Tally(key: $0.groupId, cents: $0.cents, count: $0.count) }
            let people: [Tally<String>] = want.people.map { Tally(key: $0.userId, cents: $0.cents, count: $0.count) }
            #expect(f.categories == categories, "\(n)"); #expect(f.groups == groups, "\(n)"); #expect(f.people == people, "\(n)")
            let before: SpentBefore? = want.previous.map { SpentBefore(start: $0.start, end: $0.end, cents: $0.total) }
            #expect(f.before == before, "\(n)")
            let columns: [SpendColumn] = c.columns.map { SpendColumn(from: $0.from, to: $0.to, cents: $0.cents, count: $0.count) }, got: [SpendColumn] = spendColumns(f, week: range.byWeek, today: today)
            #expect(got == columns, "\(n)")
            let largest: [String] = c.largest.map { "\($0.id) \($0.cents)" }, top: [String] = f.rows.prefix(5).map { "\($0.id) \($0.cents)" }
            #expect(top == largest, "\(n)")
        }
    }
    /// Home's graph, the quick look and the full view say the same for the last 30 days.
    @Test func agreesWithHome() throws {
        let f = figures(expenses, me: "me", SpendQuestion(range: .m1, currency: "INR"), personal: all.personal, today: today)
        let home = try #require(spendSeries(spendRows(expenses, me: "me", currency: "INR"), range: .m1, now: today).last)
        #expect(home.cents == f.total); #expect(home.count == f.count)
    }
    @Test func anAnswerIsUsedOnlyWhenItIsWhatWasAsked() throws {
        let said = #"{"personId":"asha","basis":"share","window":{"start":"2026-11-25","end":"2026-12-24"},"allCount":1,"totalCents":5,"count":1,"categories":[],"days":[],"groups":[{"groupId":null,"cents":5,"count":1}],"people":[]}"#
        var a = try JSONDecoder().decode(Insights.self, from: Data(said.utf8))
        let q = SpendQuestion(range: .m1, currency: "INR", by: SpendFilters(person: "asha"))
        #expect(a.figures(q)?.total == 5)
        #expect(a.figures(SpendQuestion(range: .m1, currency: "INR")) == nil)
        a.groups = nil
        #expect(a.figures(q) == nil)
    }
    @Test func inWords() {
        #expect(SpendRange.m1.beforeWords(SpentBefore(start: "2026-10-26", end: "2026-11-24", cents: 1)) == "the 30 days before")
        #expect(percent(1, of: 1000) == "<1%"); #expect(percent(0, of: 1000) == "0%"); #expect(percent(1, of: 3) == "33%")
        #expect(SpendRange.m3.before(Day.date("2026-05-31"))?.end == "2026-02-28")
    }
    @Test func theCardOpensPastHalfWayOrOnAFlick() {
        #expect(!opensAfter(100, width: 338, speed: 0)); #expect(opensAfter(200, width: 338, speed: 0)); #expect(opensAfter(60, width: 338, speed: 900)); #expect(!opensAfter(300, width: 338, speed: -900))
    }
}
