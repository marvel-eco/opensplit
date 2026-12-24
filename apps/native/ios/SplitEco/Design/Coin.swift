import SwiftUI

// The coin is the app's one piece of character: the logo's two halves. They part
// when the app opens, come together as you pull to refresh, and close into a
// whole coin when you settle up.

/// A coin with a milled edge, in the logo's 512 grid (brand-mark.tsx).
nonisolated private struct MilledCoin: Shape {
    func path(in rect: CGRect) -> Path {
        let k = rect.width / 512
        var coin = Path(ellipseIn: CGRect(x: 128, y: 128, width: 256, height: 256))
        var notches = Path()
        for i in 0..<14 {
            let a = Angle.degrees(12.857 + Double(i) * 25.714)
            let t = CGAffineTransform(translationX: 256, y: 256).rotated(by: a.radians).translatedBy(x: -256, y: -256)
            notches.addPath(Path(roundedRect: CGRect(x: 249, y: 124, width: 14, height: 18), cornerRadius: 5), transform: t)
        }
        coin = coin.subtracting(notches)
        return coin.applying(CGAffineTransform(scaleX: k, y: k))
    }
}

nonisolated private struct HalfPlane: Shape {
    var right: Bool
    func path(in rect: CGRect) -> Path {
        let k = rect.width / 512
        let p: [(CGFloat, CGFloat)] = right
            ? [(352.8, -132.1), (159.2, 644.1), (547.3, 740.9), (740.9, -35.3)]
            : [(352.8, -132.1), (159.2, 644.1), (-228.9, 547.3), (-35.3, -228.9)]
        return Path { q in q.addLines(p.map { CGPoint(x: $0.0 * k, y: $0.1 * k) }); q.closeSubpath() }
    }
}

struct BrandCoin: View {
    /// 0 is whole, 1 is the logo's cut.
    var gap: Double = 1
    var size: CGFloat = 80
    var body: some View {
        // The coin fills the middle half of the logo's grid; draw it at twice the size and let it overhang.
        let grid = size * 2, k = grid / 512
        ZStack {
            MilledCoin().fill(Color.coinDark).clipShape(HalfPlane(right: false)).offset(x: -22.8 * k * gap, y: 25.2 * k * gap)
            MilledCoin().fill(Color.coinLight).clipShape(HalfPlane(right: true)).offset(x: 22.8 * k * gap, y: -25.2 * k * gap)
        }
        .frame(width: grid, height: grid)
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
