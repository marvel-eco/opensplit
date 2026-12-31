import Foundation

// The API's types, as packages/contracts/src/splits.ts and auth.ts have them.
// Only what the app reads; unknown fields are ignored.

nonisolated enum GroupType: String, Codable, CaseIterable, Sendable {
    case trip, home, couple, other, personal
    init(from decoder: Decoder) throws {
        self = GroupType(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .other
    }
    var label: String { rawValue.capitalized }
}

nonisolated enum Category: String, Codable, CaseIterable, Sendable {
    case food, groceries, transport, lodging, utilities, entertainment, general
    init(from decoder: Decoder) throws {
        self = Category(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .general
    }
}

nonisolated enum SplitMethod: String, Codable, Sendable { case equal, exact, percentage, shares, itemized }

nonisolated struct Money: Codable, Hashable, Sendable {
    var currency: String
    var amountCents: Int
}

nonisolated struct User: Codable, Hashable, Sendable {
    var id: String
    var email: String?
    var displayName: String?
    var avatarUrl: String?
}

nonisolated struct Member: Codable, Hashable, Identifiable, Sendable {
    var userId: String
    var displayName: String
    var email: String?
    var avatarUrl: String?
    var role: String?
    var id: String { userId }
}

nonisolated struct SplitGroup: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var name: String
    var type: GroupType
    var defaultCurrency: String
    var simplifyDebts: Bool
    var inviteCode: String
    var createdBy: String
    var members: [Member]
    var orgId: String?
    var archivedAt: String?
}

nonisolated struct Payer: Codable, Hashable, Sendable { var userId: String; var paidCents: Int }
nonisolated struct Share: Codable, Hashable, Sendable { var userId: String; var owedCents: Int; var shareInput: String? }

nonisolated struct Expense: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var groupId: String?
    var description: String
    var category: Category
    var currency: String
    var amountCents: Int
    var splitMethod: SplitMethod
    var paidByUserId: String
    var expenseDate: String
    var notes: String?
    var status: String?
    var createdBy: String
    var createdAt: String
    var payers: [Payer]
    var shares: [Share]
    var commentCount: Int?
    var eventId: String?
    var recurringRuleId: String?
    var receiptUrl: String?
    var draftState: DraftState?
    var orgId: String?
    var deletedAt: String?

    var isOpen: Bool { status == "open" }
    /// What you paid less your share: positive is in your favour.
    func net(for me: String) -> Int {
        if isOpen { return 0 }
        return payers.filter { $0.userId == me }.reduce(0) { $0 + $1.paidCents }
            - shares.filter { $0.userId == me }.reduce(0) { $0 + $1.owedCents }
    }
}

nonisolated struct Settlement: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var groupId: String?
    var fromUserId: String
    var toUserId: String
    var currency: String
    var amountCents: Int
    var paymentMethod: String
    var note: String?
    var settledAt: String
}

nonisolated struct Friend: Codable, Hashable, Identifiable, Sendable {
    var userId: String
    var displayName: String
    var email: String?
    var avatarUrl: String?
    var netBalances: [Money]?
    var sharedGroupIds: [String]?
    var id: String { userId }
}

nonisolated struct GroupSummary: Codable, Hashable, Sendable {
    var groupId: String
    var name: String
    var actorBalances: [Money]
    var totalSpent: [Money]
}

nonisolated struct Balances: Codable, Hashable, Sendable {
    var overallBalances: [Money]
    var youOwe: [Money]
    var youAreOwed: [Money]
    var friends: [Friend]
    var groups: [GroupSummary]
    /// Everyone's own sum, over everything you can see. The server says it since saving became instant.
    var nets: [Net]?
}
nonisolated struct Net: Codable, Hashable, Sendable { var userId: String; var currency: String; var amountCents: Int }

nonisolated struct Transfer: Codable, Hashable, Sendable {
    var fromUserId: String
    var toUserId: String
    var currency: String
    var amountCents: Int
}

nonisolated struct GroupBalances: Codable, Hashable, Sendable {
    var transfers: [Transfer]
    var members: [Sum]?
    var simplifyDebts: Bool?
    nonisolated struct Sum: Codable, Hashable, Sendable { var userId: String; var balances: [Money] }
}

nonisolated struct ActivityItem: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var kind: String
    var groupId: String?
    var groupName: String?
    var expenseId: String?
    var title: String
    var subtitle: String
    var currency: String?
    var amountCents: Int?
    var actorUserId: String
    var actorName: String
    var createdAt: String
    var expenseTitle: String?
    var category: Category?
    var myNetCents: Int?
    var fromUserId: String?
    var fromName: String?
    var toUserId: String?
    var toName: String?
}

nonisolated struct Comment: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var authorUserId: String
    var authorName: String
    var body: String
    var createdAt: String
}

nonisolated struct AppNotification: Codable, Hashable, Identifiable, Sendable {
    var id: String
    var type: String
    var title: String
    var body: String
    var groupId: String?
    var expenseId: String?
    var actorUserId: String?
    var actorName: String?
    var createdAt: String
    var readAt: String?
}

nonisolated struct PaymentHandle: Codable, Hashable, Sendable { var userId: String; var upiId: String }

nonisolated struct Insights: Codable, Hashable, Sendable {
    struct CategoryTotal: Codable, Hashable, Sendable { var category: Category; var cents: Int; var count: Int }
    struct DayTotal: Codable, Hashable, Sendable { var day: String; var cents: Int; var count: Int }
    struct Previous: Codable, Hashable, Sendable { var start: String; var end: String; var totalCents: Int }
    struct GroupTotal: Codable, Hashable, Sendable { var groupId: String?; var cents: Int; var count: Int }
    struct PersonTotal: Codable, Hashable, Sendable { var userId: String; var cents: Int; var count: Int }
    /// What it was narrowed to, said back. An older server leaves out what it doesn't know.
    var groupId: String?
    var category: Category?
    var basis: String?
    var personId: String?
    var window: DaySpan
    var currencies: [String]?
    var hasPersonal: Bool?
    var allCount: Int
    var totalCents: Int
    var count: Int
    var firstDay: String?
    var categories: [CategoryTotal]
    var days: [DayTotal]
    var previous: Previous?
    var groups: [GroupTotal]?
    var people: [PersonTotal]?
}
/// Days as yyyy-mm-dd, both included; nil is no bound.
nonisolated struct DaySpan: Codable, Hashable, Sendable {
    var start: String?
    var end: String?
    func contains(_ day: String) -> Bool { (start.map { day >= $0 } ?? true) && (end.map { day <= $0 } ?? true) }
}

nonisolated struct ParticipantInput: Codable, Hashable, Sendable {
    var userId: String
    var exactCents: Int?
    var percentage: Double?
    var shares: Double?
}

nonisolated struct ExpenseBody: Codable, Hashable, Sendable {
    /// A new one brings its own, so sending it again can't add it twice.
    var id: String?
    var groupId: String?
    var description: String
    var category: Category
    var currency: String
    var amountCents: Int
    var splitMethod: SplitMethod
    var paidByUserId: String
    var payers: [Payer]?
    var participants: [ParticipantInput]
    var expenseDate: String
    var notes: String?
    var eventId: String?
    var receiptUrl: String?
    var status = "finalized"
    var draftState: DraftState?
    /// An edit leaves the group out, so the expense stays where it is.
    var omitGroup = false

    enum CodingKeys: String, CodingKey { case id, groupId, description, category, currency, amountCents, splitMethod, paidByUserId, payers, participants, expenseDate, notes, eventId, receiptUrl, status, draftState }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encodeIfPresent(id, forKey: .id)
        if !omitGroup { try c.encode(groupId, forKey: .groupId) }
        try c.encode(description, forKey: .description)
        try c.encode(category, forKey: .category)
        try c.encode(currency, forKey: .currency)
        try c.encode(amountCents, forKey: .amountCents)
        try c.encode(splitMethod, forKey: .splitMethod)
        try c.encode(paidByUserId, forKey: .paidByUserId)
        try c.encodeIfPresent(payers, forKey: .payers)
        try c.encode(participants, forKey: .participants)
        try c.encode(expenseDate, forKey: .expenseDate)
        try c.encode(notes, forKey: .notes)
        try c.encode(eventId, forKey: .eventId)
        try c.encodeIfPresent(receiptUrl, forKey: .receiptUrl)
        try c.encode(status, forKey: .status)
        try c.encode(draftState, forKey: .draftState)
    }
}

nonisolated struct Budget: Codable, Hashable, Identifiable, Sendable { var category: String; var currency: String; var limitCents: Int; var id: String { category + currency } }
nonisolated struct RecurringRule: Codable, Hashable, Identifiable, Sendable {
    var id: String; var groupId: String?; var description: String; var currency: String; var amountCents: Int
    var cadence: String; var nextRunDate: String; var active: Bool
}
nonisolated struct GroupEvent: Codable, Hashable, Identifiable, Sendable { var id: String; var name: String; var emoji: String; var startDate: String; var endDate: String?; var expenseCount: Int }
nonisolated struct Bill: Codable, Hashable, Identifiable, Sendable {
    var id: String; var kind: String; var status: String; var merchant: String?; var totalCents: Int?; var currency: String?; var date: String?
    var summary: String; var expenseId: String?; var createdAt: String; var expiresAt: String?; var scan: Scan
}
/// What the server read from a photo.
nonisolated struct Scan: Codable, Hashable, Sendable {
    nonisolated struct Item: Codable, Hashable, Sendable { var name: String; var quantity: Double; var unitCents: Int?; var totalCents: Int }
    nonisolated struct Receipt: Codable, Hashable, Sendable {
        var merchant: String?; var date: String?; var currency: String?; var items: [Item]; var subtotalCents: Int?; var taxCents: Int?; var taxLabel: String?
        var serviceCents: Int?; var discountCents: Int?; var tipCents: Int?; var totalCents: Int?; var category: Category?
    }
    nonisolated struct Odometer: Codable, Hashable, Sendable { nonisolated struct Trip: Codable, Hashable, Sendable { var label: String?; var value: Double }; var reading: Double?; var unit: String; var trips: [Trip]? }
    var kind: String; var confidence: Double; var receipt: Receipt?; var odometer: Odometer?; var summary: String
}

nonisolated struct SettlementBody: Encodable, Sendable {
    var groupId: String?
    var fromUserId: String
    var toUserId: String
    var currency: String
    var amountCents: Int
    var paymentMethod: String
}
