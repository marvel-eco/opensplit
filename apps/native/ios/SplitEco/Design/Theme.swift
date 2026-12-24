import SwiftUI

// SplitEco's colours (epic own-look, §2): black and white, green and red kept
// for money, amber only for the coin. Same values as sw-ui.tsx.

nonisolated enum Appearance: String, CaseIterable, Identifiable {
    case system, light, gray, black
    var id: String { rawValue }
    var label: String { self == .system ? "System" : rawValue.capitalized }
    var scheme: ColorScheme? { self == .system ? nil : self == .light ? .light : .dark }
}

/// Whether dark means Black rather than Gray, carried as a trait so every colour follows it at once.
nonisolated struct PitchBlack: UITraitDefinition, EnvironmentKey, UITraitBridgedEnvironmentKey {
    static let defaultValue = false
    static func read(from traits: UITraitCollection) -> Bool { traits[PitchBlack.self] }
    static func write(to traits: inout any UIMutableTraits, value: Bool) { traits[PitchBlack.self] = value }
}
extension EnvironmentValues {
    var pitchBlack: Bool { get { self[PitchBlack.self] } set { self[PitchBlack.self] = newValue } }
}

nonisolated extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
    }
}
nonisolated extension Color {
    init(hex: UInt32) { self.init(uiColor: UIColor(hex: hex)) }
    init(_ light: UInt32, _ gray: UInt32, _ black: UInt32? = nil) {
        self.init(uiColor: UIColor { t in
            t.userInterfaceStyle == .dark ? UIColor(hex: t[PitchBlack.self] ? black ?? gray : gray) : UIColor(hex: light)
        })
    }

    static let page = Color(0xFFFFFF, 0x1A1B1D, 0x000000)
    static let card = Color(0xF4F5F7, 0x232427, 0x141416)
    static let raised = Color(0xE9EBEF, 0x2E2F33, 0x232326)
    static let line = Color(0xE4E6EA, 0x343539, 0x2A2A2D)
    static let strong = Color(0xC5C9D0, 0x525359, 0x4C4C51)
    /// Account pages: grouped lists on a tinted page.
    static let grouped = Color(0xF2F3F5, 0x1A1B1D, 0x000000)
    static let cell = Color(0xFFFFFF, 0x232427, 0x141416)
    static let sheet = Color(0xFFFFFF, 0x232427, 0x1B1B1E)
    static let ink = Color(0x14161A, 0xEDEDED)
    static let ink2 = Color(0x3F4550, 0xC6C6C6)
    static let muted = Color(0x5B6270, 0xA0A0A0)
    static let action = Color(0x14161A, 0xEDEDED, 0xFFFFFF)
    static let onAction = Color(0xFFFFFF, 0x14161A, 0x000000)
    static let owed = Color(0x1E7A34, 0x86C49A)
    static let owe = Color(0xB3261E, 0xE8908A)
    static let coinDark = Color(hex: 0xF5A524)
    static let coinLight = Color(hex: 0xFFC857)

    static func money(_ cents: Int) -> Color { cents == 0 ? .muted : cents > 0 ? .owed : .owe }
}

/// The design's springs. Pages, zooms and sheets are the system's own. With
/// Reduce Motion on, everything becomes a short cross-fade.
@MainActor enum Motion {
    static var still: Bool { UIAccessibility.isReduceMotionEnabled }
    private static func or(_ a: Animation) -> Animation { still ? .easeOut(duration: 0.15) : a }
    static var page: Animation { or(.spring(response: 0.42, dampingFraction: 1)) }
    static var menu: Animation { or(.spring(response: 0.34, dampingFraction: 0.74)) }
    static var snap: Animation { or(.spring(response: 0.30, dampingFraction: 0.82)) }
    static var zoom: Animation { or(.spring(response: 0.46, dampingFraction: 0.84)) }
    static var fade: Animation { .easeOut(duration: still ? 0.15 : 0.18) }
    /// Amounts rolling to a new value.
    static var roll: Animation { or(.smooth(duration: 0.7)) }
    /// The coin's halves closing: 430 ms with a small overshoot.
    static var coin: Animation { or(.timingCurve(0.3, 1.45, 0.55, 1, duration: 0.43)) }
}

nonisolated extension Category {
    var label: String {
        switch self {
        case .food: "Dining"; case .groceries: "Groceries"; case .transport: "Transport"; case .lodging: "Stay"
        case .utilities: "Bills"; case .entertainment: "Fun"; case .general: "General"
        }
    }
    var symbol: String {
        switch self {
        case .food: "fork.knife"; case .groceries: "basket.fill"; case .transport: "car.fill"; case .lodging: "bed.double.fill"
        case .utilities: "bolt.fill"; case .entertainment: "ticket.fill"; case .general: "doc.text.fill"
        }
    }
    var color: Color {
        switch self {
        case .transport: Color(0x257DE0, 0x338CED); case .food: Color(0xF47230, 0xE76624); case .groceries: Color(0x00B894, 0x00A888)
        case .utilities: Color(0xF2A600, 0xD28E05); case .entertainment: Color(0xEE7FAC, 0xE24D8B); case .lodging: Color(0x008A17, 0x0AAC23)
        case .general: Color(0x8A8F94, 0x8A8F94)
        }
    }
}

nonisolated extension GroupType {
    var symbol: String {
        switch self { case .trip: "airplane"; case .home: "house.fill"; case .couple: "heart.fill"; case .other: "square.on.circle.fill"; case .personal: "person.fill" }
    }
    var gradient: [Color] {
        let c: (UInt32, UInt32) = switch self {
        case .trip: (0x5B8FD6, 0x2F548C); case .home: (0xC47C46, 0x8A4F2A); case .couple: (0xD6708A, 0x93405A)
        case .other: (0x8A92A1, 0x4B5261); case .personal: (0xA8923C, 0x6F5F22)
        }
        return [Color(hex: c.0), Color(hex: c.1)]
    }
}

/// A person's tint, from their id alone, the same on every screen and on the web (lib/person-avatar.ts).
nonisolated enum Tint {
    private static let light: [(UInt32, UInt32)] = [(0xDCEBE6, 0x2C5A4E), (0xF3E3DA, 0x7A4526), (0xE7E2F3, 0x514180), (0xDDE8F1, 0x2D5273), (0xEBEBD6, 0x55561F), (0xF3E0E5, 0x7D3349)]
    private static let dark: [(UInt32, UInt32)] = [(0x2F4540, 0xA9D3C6), (0x4A3A33, 0xE6BFA9), (0x3F3A50, 0xC9BFE6), (0x33424F, 0xAECBE3), (0x454631, 0xD3D3A4), (0x4B373E, 0xE5B8C4)]

    static func index(_ id: String) -> Int {
        var h: UInt32 = 2_166_136_261
        for u in id.utf16 { h ^= UInt32(u); h = h &* 16_777_619 }
        h ^= h >> 15
        return Int(h % 6)
    }
    static func fill(_ i: Int) -> Color { Color(light[i].0, dark[i].0) }
    static func text(_ i: Int) -> Color { Color(light[i].1, dark[i].1) }
    /// The stronger tone of a tint, for a person's piece of the coin.
    static func piece(_ i: Int) -> Color {
        let v: [(UInt32, UInt32)] = [(0x4E9C88, 0x7FBCAB), (0xCB7F55, 0xDB9F7E), (0x8671C4, 0xA898DA), (0x4F88B8, 0x82B0D6), (0x9A9A3C, 0xBCBC74), (0xC4607D, 0xD98CA2)]
        return Color(v[i].0, v[i].1)
    }
    static func initials(_ name: String) -> String {
        let words = name.replacing(#/\([^)]*\)/#, with: " ").split(whereSeparator: \.isWhitespace)
        let firsts = words.compactMap { $0.first { $0.isLetter || $0.isNumber } }
        guard let f = firsts.first, f.isLetter || firsts.contains(where: \.isLetter) else { return "" }
        let two = firsts.count > 1 && f.isCased && firsts.last!.isCased
        return (two ? String(f) + String(firsts.last!) : String(f)).uppercased()
    }
}
