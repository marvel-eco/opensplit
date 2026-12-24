import UIKit

/// The design's haptic points (build-spec.md, "Motion and haptics"). Each is the
/// UIKit twin of the SensoryFeedback value named there, called on the frame the
/// thing happens. Taps that only move you somewhere stay silent; switches,
/// menus and swipe actions have the system's own.
@MainActor enum Haptics {
    private static let light = UIImpactFeedbackGenerator(style: .light)
    private static let medium = UIImpactFeedbackGenerator(style: .medium)
    private static let soft = UIImpactFeedbackGenerator(style: .soft)
    private static let pick = UISelectionFeedbackGenerator()
    private static let note = UINotificationFeedbackGenerator()

    static func warm() { soft.prepare(); pick.prepare(); light.prepare() }
    /// Changing tab, ticking a person, a step, a filter, each point of the graph.
    static func tick() { pick.selectionChanged(); pick.prepare() }
    static func key() { soft.impactOccurred(intensity: 0.6); soft.prepare() }
    /// Add expense opening, and pull to refresh passing its threshold.
    static func bump() { light.impactOccurred(); light.prepare() }
    static func delete() { medium.impactOccurred() }
    static func success() { note.notificationOccurred(.success) }
    static func error() { note.notificationOccurred(.error) }
}
