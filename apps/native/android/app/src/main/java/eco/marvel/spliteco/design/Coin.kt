package eco.marvel.spliteco.design

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.max

// The coin is the app's one piece of character. It is whole when nothing is
// owed, and cut when something is.

/** The two halves of a milled coin, in the logo's 512 grid (brand-mark.tsx). */
private val halves: Pair<Path, Path> by lazy {
    val coin = Path().apply { addOval(Rect(128f, 128f, 384f, 384f)) }
    val notches = Path()
    repeat(14) { i ->
        val notch = Path().apply { addRoundRect(RoundRect(Rect(249f, 124f, 263f, 142f), CornerRadius(5f))) }
        notch.transform(Matrix().apply { translate(256f, 256f); rotateZ(12.857f + i * 25.714f); translate(-256f, -256f) })
        notches.addPath(notch)
    }
    val milled = Path().apply { op(coin, notches, PathOperation.Difference) }
    fun side(vararg p: Pair<Float, Float>) = Path().apply {
        val plane = Path().apply { moveTo(p[0].first, p[0].second); p.drop(1).forEach { lineTo(it.first, it.second) }; close() }
        op(milled, plane, PathOperation.Intersect)
    }
    side(352.8f to -132.1f, 159.2f to 644.1f, -228.9f to 547.3f, -35.3f to -228.9f) to side(352.8f to -132.1f, 159.2f to 644.1f, 547.3f to 740.9f, 740.9f to -35.3f)
}

/** [gap] 0 is whole, 1 is the logo's cut. Read while drawing, so it animates without recomposing. */
@Composable fun BrandCoin(size: Dp, modifier: Modifier = Modifier, dark: Color = CoinDark, light: Color = CoinLight, gap: () -> Float = { 1f }) {
    Canvas(modifier.size(size)) {
        // The coin fills the middle half of the logo's grid.
        val k = this.size.width * 2 / 512; val g = gap()
        fun half(path: Path, color: Color, s: Float) = withTransform({
            translate(-this@Canvas.size.width / 2 + s * 22.8f * k * g, -this@Canvas.size.height / 2 - s * 25.2f * k * g); scale(k, k, Offset.Zero)
        }) { drawPath(path, color) }
        half(halves.first, dark, -1f); half(halves.second, light, 1f)
    }
}
