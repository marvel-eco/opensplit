import Foundation

// Who an expense is with (lib/ready-answers.ts). apps/native/shared/ready-answers.json holds the worked examples all three apps are held to.
// Nothing here picks for you.

/// Why something is suggested. `at` is when that split was added.
nonisolated enum Why: Hashable, Sendable { case last(at: String), before(at: String), people(String, at: String), usual(Category), personal }

/// One whole choice: a group, some people without one, or Personal.
nonisolated enum Answer: Hashable, Sendable { case group(String, Why), people([String], Why), personal }

/// Groups you can split in: not Personal, not archived, and with somebody else in them.
nonisolated func splitGroups(_ groups: [SplitGroup], me: String) -> [SplitGroup] {
    groups.filter { g in g.type != .personal && g.archivedAt == nil && g.members.contains { $0.userId != me } }
}

nonisolated extension Expense {
    /// Everyone else in it, whether they owe or paid, by id.
    func others(than me: String) -> [String] { Set(shares.map(\.userId) + payers.map(\.userId)).subtracting([me]).sorted() }
}

/// Up to four, from the expenses you added yourself: the group you used last; the people you last split with outside a group;
/// the group you add this category to most, or else the one before the last; and Personal. One with nothing behind it is left out.
nonisolated func readyAnswers(_ expenses: [Expense], groups: [SplitGroup], me: String, category: Category, known: (String) -> Bool = { _ in true }) -> [Answer] {
    let open = Set(splitGroups(groups, me: me).map(\.id))
    // Newest first; two in the same moment keep one order.
    let mine = expenses.filter { $0.createdBy == me && $0.deletedAt == nil }.sorted { ($0.createdAt, $0.id) > ($1.createdAt, $1.id) }
    let grouped = mine.compactMap { e in e.groupId.flatMap { open.contains($0) ? (group: $0, expense: e) : nil } }
    var out: [Answer] = []

    let last = grouped.first
    if let last { out.append(.group(last.group, .last(at: last.expense.createdAt))) }
    if let loose = mine.first(where: { e in e.groupId == nil && !e.others(than: me).isEmpty && e.others(than: me).allSatisfy(known) }) {
        out.append(.people(loose.others(than: me), .people(loose.description, at: loose.createdAt)))
    }

    let rest = grouped.filter { $0.group != last?.group }
    // "General" is what an expense is before anything says otherwise, so it says nothing about a group. Ties go to the group used more recently.
    var counts: [String: Int] = [:], order: [String] = []
    if category != .general { for r in rest where r.expense.category == category { if counts[r.group] == nil { order.append(r.group) }; counts[r.group, default: 0] += 1 } }
    if let most = counts.values.max(), let usual = order.first(where: { counts[$0] == most }) { out.append(.group(usual, .usual(category))) }
    else if let before = rest.first { out.append(.group(before.group, .before(at: before.expense.createdAt))) }
    return out + [.personal]
}

/// The groups all these people are in: a group of exactly them first, then the one used last, then the smallest, then by name.
nonisolated func sharedGroups(_ people: [String], groups: [SplitGroup], expenses: [Expense], me: String) -> [SplitGroup] {
    if people.isEmpty { return [] }
    var used: [String: String] = [:]
    for e in expenses { if let g = e.groupId, e.createdBy == me, e.deletedAt == nil { used[g] = max(used[g] ?? "", e.createdAt) } }
    func size(_ g: SplitGroup) -> Int { g.members.count { $0.userId != me } }
    return splitGroups(groups, me: me).filter { g in people.allSatisfy { p in g.members.contains { $0.userId == p } } }.sorted { a, b in
        let exactly = (size(a) == people.count, size(b) == people.count)
        if exactly.0 != exactly.1 { return exactly.0 }
        let at = (used[a.id] ?? "", used[b.id] ?? "")
        if at.0 != at.1 { return at.0 > at.1 }
        if size(a) != size(b) { return size(a) < size(b) }
        let named = a.name.localizedCompare(b.name)
        return named == .orderedSame ? a.id < b.id : named == .orderedAscending
    }
}

nonisolated extension SplitGroup {
    /// Whom it adds to the people already picked.
    func adds(to people: [String], me: String) -> [String] { members.map(\.userId).filter { $0 != me && !people.contains($0) } }
}

/// Up to `most` others who share the most groups with the picked people, with how many.
nonisolated func oftenWith(_ people: [String], groups: [SplitGroup], me: String, most: Int) -> [(id: String, groups: Int)] {
    var n: [String: Int] = [:]
    for g in splitGroups(groups, me: me) where g.members.contains(where: { people.contains($0.userId) }) { for id in g.adds(to: people, me: me) { n[id, default: 0] += 1 } }
    return n.map { (id: $0.key, groups: $0.value) }.sorted { $0.groups != $1.groups ? $0.groups > $1.groups : $0.id < $1.id }.prefix(most).map { $0 }
}

private nonisolated func plain(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil).trimmingCharacters(in: .whitespacesAndNewlines) }
/// The ones it finds: those that start with it, then those where a word does, then those with it somewhere inside; each by name.
private nonisolated func best<T>(_ list: [T], _ name: (T) -> String, _ q: String) -> [T] {
    list.compactMap { t -> (T, Int, String)? in
        let n = plain(name(t))
        let rank: Int? = n.hasPrefix(q) ? 0 : n.split(whereSeparator: { $0.isWhitespace || "-_.".contains($0) }).contains { $0.hasPrefix(q) } ? 1 : n.contains(q) ? 2 : nil
        return rank.map { (t, $0, name(t)) }
    }
    .sorted { $0.1 != $1.1 ? $0.1 < $1.1 : $0.2.localizedCompare($1.2) == .orderedAscending }.map(\.0)
}

/// `of` is whose shared groups to list under the matches: the one person found, or everyone named in "Asha and Ben".
nonisolated struct Found: Sendable { var people: [Friend] = []; var groups: [SplitGroup] = []; var of: [String] = [] }

/// What a typed name finds: at most five, people and groups together. "Asha and Ben" finds both people.
nonisolated func findAnswers(_ typed: String, people: [Friend], groups: [SplitGroup], me: String) -> Found {
    let q = plain(typed)
    if q.isEmpty { return Found() }
    let open = splitGroups(groups, me: me)
    let parts = q.split(separator: #/\s*(?:,|&|\+|\band\b)\s*/#).map(String.init).filter { !$0.isEmpty }
    if parts.count > 1 {
        var all: [Friend] = [], missed = false
        for p in parts { if let f = best(people, \.displayName, p).first { if !all.contains(where: { $0.userId == f.userId }) { all.append(f) } } else { missed = true } }
        if !missed, all.count > 1 { return Found(people: all, groups: Array(best(open, \.name, q).prefix(max(0, 5 - all.count))), of: all.map(\.userId)) }
    }
    let ps = best(people, \.displayName, q), gs = best(open, \.name, q), shown = Array(ps.prefix(max(3, 5 - gs.count)))
    return Found(people: shown, groups: Array(gs.prefix(5 - shown.count)), of: ps.count == 1 ? [ps[0].userId] : [])
}

/// Where the last split went. Kept only while the app runs: opening it again starts on Personal.
nonisolated struct LastSplit: Hashable, Sendable { var at: Date; var group: String?; var people: [String] }
/// `same`: it is where the split before this one went.
nonisolated struct Start: Hashable, Sendable { var group: String?; var people: [String] = []; var same = false }
nonisolated let samePlace: TimeInterval = 10 * 60

/// Where Add expense starts: a group's page is that group and a person's page that person. Anywhere else it is Personal,
/// or for ten minutes after a split the same place as that split.
nonisolated func startPlace(group: String?, person: String?, last: LastSplit?, now: Date) -> Start {
    if let group { return Start(group: group) }
    if let person { return Start(people: [person]) }
    if let last, (0..<samePlace).contains(now.timeIntervalSince(last.at)), last.group != nil || !last.people.isEmpty { return Start(group: last.group, people: last.people, same: true) }
    return Start()
}

/// "Asha", "Asha and Ben", "Asha, Ben and Chitra".
nonisolated func andList(_ names: [String]) -> String { names.count < 2 ? names.first ?? "" : names.dropLast().joined(separator: ", ") + " and " + names.last! }

/// Where it goes, said three times: in the box at the top, on the line under it and on Save.
nonisolated struct Destination: Hashable, Sendable {
    var box: String, line: String, save: String

    /// `out` are the names left out of a group's split; `people` those picked without a group.
    init(group: (name: String, personal: Bool, size: Int)?, out: [String] = [], people: [String] = [], same: Bool = false) {
        func short(_ names: [String]) -> String { withNames(names.map { $0.split(separator: " ").first.map(String.init) ?? $0 }) }
        func said(_ line: String) -> String { same ? "Same as your last split · \(line)" : line }
        if group?.personal == true || (group == nil && people.isEmpty) { box = "Personal"; line = "Only you see it"; save = "Save to Personal" }
        else if let group {
            let n = group.size - out.count
            box = out.isEmpty ? group.name : "\(group.name) without \(short(out))"; line = said("\(n) \(n == 1 ? "person" : "people")"); save = "Save to \(group.name)"
        } else { box = "With \(short(people))"; line = said("\(people.count + 1) people, no group"); save = "Save with \(short(people))" }
    }
    init(box: String, line: String, save: String) { self.box = box; self.line = line; self.save = save }
}
