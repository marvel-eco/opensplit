package eco.marvel.spliteco.design

import androidx.compose.animation.core.FiniteAnimationSpec
import android.animation.ValueAnimator
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.Category
import eco.marvel.spliteco.core.GroupType

// SplitEco's colours, from the approved design: black and white, green and red
// kept for money, amber only for the coin. Same values as Theme.swift.

data class Palette(
    val dark: Boolean, val page: Color,
    /** Raised: lists, cards, bars. */ val card: Color,
    /** Fields, and anything pressed. */ val raised: Color,
    val line: Color, val strong: Color, val ink: Color, val muted: Color, val action: Color, val onAction: Color, val owed: Color, val owe: Color,
    /** Sheets, and the Account pages with the cards on them. */
    val sheet: Color, val grouped: Color, val cell: Color,
) { fun money(cents: Long) = if (cents == 0L) muted else if (cents > 0) owed else owe }

private fun c(v: Long) = Color(0xFF000000 or v)
private val Light = Palette(false, c(0xFFFFFF), c(0xF4F5F7), c(0xE9EBEF), c(0xE4E6EA), c(0xC5C9D0), c(0x14161A), c(0x5B6270), c(0x14161A), c(0xFFFFFF), c(0x1E7A34), c(0xB3261E), c(0xF4F5F7), c(0xF2F3F5), c(0xFFFFFF))
private val Gray = Palette(true, c(0x1A1B1D), c(0x232427), c(0x2E2F33), c(0x343539), c(0x525359), c(0xEDEDED), c(0xA0A0A0), c(0xEDEDED), c(0x14161A), c(0x86C49A), c(0xE8908A), c(0x232427), c(0x1A1B1D), c(0x232427))
private val Black = Gray.copy(page = c(0x000000), card = c(0x141416), raised = c(0x232326), line = c(0x2A2A2D), strong = c(0x4C4C51), action = c(0xFFFFFF), onAction = c(0x000000), sheet = c(0x1B1B1E), grouped = c(0x000000), cell = c(0x141416))
/** What category icons are drawn in, on their colour. */
val OnColor = c(0x14161A)
val CoinDark = c(0xF5A524)
val CoinLight = c(0xFFC857)

private val LocalPalette = staticCompositionLocalOf { Light }
val P: Palette @Composable @ReadOnlyComposable get() = LocalPalette.current

/** The design's springs. With animations off in the phone's settings, Compose skips them all by itself. */
object Motion {
    fun <T> page(): FiniteAnimationSpec<T> = spring(0.9f, 380f)
    fun <T> zoom(): FiniteAnimationSpec<T> = spring(0.8f, 300f)
    fun <T> menu(): FiniteAnimationSpec<T> = spring(0.7f, 800f)
    fun <T> snap(): FiniteAnimationSpec<T> = spring(0.6f, 800f)
    fun <T> fade(delay: Int = 0): FiniteAnimationSpec<T> = tween(150, delay)
    /** The coin closing: 430 ms with a small overshoot. */
    fun <T> coin(): FiniteAnimationSpec<T> = spring(0.62f, 260f)
    /** Someone turned animations off: nothing may loop. */
    val still get() = !ValueAnimator.areAnimatorsEnabled()
}

@Composable fun SplitEcoTheme(appearance: String, content: @Composable () -> Unit) {
    val dark = when (appearance) { "light" -> false; "gray", "black" -> true; else -> isSystemInDarkTheme() }
    val p = if (!dark) Light else if (appearance == "black") Black else Gray
    val base = if (dark) darkColorScheme() else lightColorScheme()
    val scheme = base.copy(
        primary = p.action, onPrimary = p.onAction, primaryContainer = p.raised, onPrimaryContainer = p.ink, secondary = p.ink, onSecondary = p.page,
        secondaryContainer = p.raised, onSecondaryContainer = p.ink, tertiary = p.ink, background = p.page, onBackground = p.ink, surface = p.page, onSurface = p.ink,
        surfaceVariant = p.card, onSurfaceVariant = p.muted, surfaceContainerLowest = p.page, surfaceContainerLow = p.sheet, surfaceContainer = p.card,
        surfaceContainerHigh = p.card, surfaceContainerHighest = p.raised, outline = p.muted, outlineVariant = p.line, error = p.owe, onError = p.page,
        inverseSurface = p.ink, inverseOnSurface = p.page, surfaceTint = Color.Transparent,
    )
    CompositionLocalProvider(LocalPalette provides p) {
        MaterialTheme(scheme, shapes = Shapes(small = RoundedCornerShape(12.dp), medium = RoundedCornerShape(18.dp), large = RoundedCornerShape(24.dp)), typography = Type, content = content)
    }
}

/** Money lines up digit under digit. */
val Digits = TextStyle(fontFeatureSettings = "tnum")
private val Type = Typography().run { copy(
    displayMedium = displayMedium.copy(fontSize = 45.sp, lineHeight = 50.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.9).sp),
    headlineMedium = headlineMedium.copy(fontSize = 28.sp, fontWeight = FontWeight.Normal),
    headlineSmall = headlineSmall.copy(fontSize = 24.sp, fontWeight = FontWeight.SemiBold),
    titleLarge = titleLarge.copy(fontSize = 22.sp, fontWeight = FontWeight.Normal),
    titleMedium = titleMedium.copy(fontSize = 16.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.sp),
    bodyLarge = bodyLarge.copy(fontSize = 16.sp, lineHeight = 21.sp, letterSpacing = 0.sp),
    bodyMedium = bodyMedium.copy(fontSize = 14.sp, letterSpacing = 0.sp),
    bodySmall = bodySmall.copy(fontSize = 13.sp, letterSpacing = 0.sp),
    labelLarge = labelLarge.copy(fontSize = 14.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.sp),
) }

val Category.label get() = when (this) {
    Category.Food -> "Dining"; Category.Lodging -> "Stay"; Category.Utilities -> "Bills"; Category.Entertainment -> "Fun"; else -> name
}
val Category.icon get() = when (this) {
    Category.Food -> R.drawable.ic_restaurant; Category.Groceries -> R.drawable.ic_shopping_basket; Category.Transport -> R.drawable.ic_directions_car
    Category.Lodging -> R.drawable.ic_bed; Category.Utilities -> R.drawable.ic_bolt; Category.Entertainment -> R.drawable.ic_confirmation_number; Category.General -> R.drawable.ic_description
}
@Composable fun Category.color(): Color { val d = P.dark; return when (this) {
    Category.Transport -> c(if (d) 0x338CED else 0x257DE0); Category.Food -> c(if (d) 0xE76624 else 0xF47230); Category.Groceries -> c(if (d) 0x00A888 else 0x00B894)
    Category.Utilities -> c(if (d) 0xD28E05 else 0xF2A600); Category.Entertainment -> c(if (d) 0xE24D8B else 0xEE7FAC); Category.Lodging -> c(if (d) 0x0AAC23 else 0x008A17)
    Category.General -> c(0x8A8F94)
} }
val GroupType.icon get() = when (this) {
    GroupType.Trip -> R.drawable.ic_flight; GroupType.Home -> R.drawable.ic_home; GroupType.Couple -> R.drawable.ic_favorite
    GroupType.Other -> R.drawable.ic_category; GroupType.Personal -> R.drawable.ic_person
}
val GroupType.gradient get() = when (this) {
    GroupType.Trip -> listOf(c(0x5B8FD6), c(0x2F548C)); GroupType.Home -> listOf(c(0xC47C46), c(0x8A4F2A)); GroupType.Couple -> listOf(c(0xD6708A), c(0x93405A))
    GroupType.Other -> listOf(c(0x8A92A1), c(0x4B5261)); GroupType.Personal -> listOf(c(0xA8923C), c(0x6F5F22))
}

/** A person's tint, from their id alone, the same on every screen and on the web (lib/person-avatar.ts). */
object Tint {
    private val light = listOf(0xDCEBE6 to 0x2C5A4E, 0xF3E3DA to 0x7A4526, 0xE7E2F3 to 0x514180, 0xDDE8F1 to 0x2D5273, 0xEBEBD6 to 0x55561F, 0xF3E0E5 to 0x7D3349)
    private val dark = listOf(0x2F4540 to 0xA9D3C6, 0x4A3A33 to 0xE6BFA9, 0x3F3A50 to 0xC9BFE6, 0x33424F to 0xAECBE3, 0x454631 to 0xD3D3A4, 0x4B373E to 0xE5B8C4)
    private val piece = listOf(0x4E9C88 to 0x7FBCAB, 0xCB7F55 to 0xDB9F7E, 0x8671C4 to 0xA898DA, 0x4F88B8 to 0x82B0D6, 0x9A9A3C to 0xBCBC74, 0xC4607D to 0xD98CA2)
    fun index(id: String): Int {
        var h = 2166136261u
        for (ch in id) { h = h xor ch.code.toUInt(); h *= 16777619u }
        h = h xor (h shr 15)
        return (h % 6u).toInt()
    }
    @Composable fun colors(id: String): Pair<Color, Color> { val v = (if (P.dark) dark else light)[index(id)]; return c(v.first.toLong()) to c(v.second.toLong()) }
    /** The stronger tone of a tint, for a person's piece of the coin. */
    @Composable fun piece(id: String): Color { val v = piece[index(id)]; return c((if (P.dark) v.second else v.first).toLong()) }
    fun initials(name: String): String {
        val firsts = name.replace(Regex("\\([^)]*\\)"), " ").split(Regex("\\s+")).mapNotNull { w -> w.firstOrNull(Char::isLetterOrDigit) }
        val f = firsts.firstOrNull() ?: return ""
        if (firsts.none(Char::isLetter)) return ""
        fun cased(ch: Char) = ch.uppercaseChar() != ch.lowercaseChar()
        return (if (firsts.size > 1 && cased(f) && cased(firsts.last())) "$f${firsts.last()}" else "$f").uppercase()
    }
}
