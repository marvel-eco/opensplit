package eco.marvel.spliteco

import androidx.compose.ui.geometry.Offset
import eco.marvel.spliteco.screens.paper
import kotlin.math.abs
import kotlin.random.Random
import org.junit.Assert.*
import org.junit.Test

/** The scanner's search for a sheet of paper, on small grey pictures made here. */
class PaperTest {
    private val w = 90; private val h = 160
    /** A bright four-sided shape on a dark table, with some noise and printed lines. */
    private fun picture(q: List<Offset>, paper: Int = 210, table: Int = 60): IntArray { val r = Random(7); return IntArray(w * h) { i ->
        val x = (i % w + 0.5f) / w; val y = (i / w + 0.5f) / h
        val inside = q.indices.all { k -> val a = q[k]; val b = q[(k + 1) % 4]; (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0 }
        val ink = inside && (i / w) % 9 == 0 && x in 0.42f..0.58f
        ((if (ink) 90 else if (inside) paper else table) + r.nextInt(-12, 12)).coerceIn(0, 255)
    } }
    private fun near(want: List<Offset>, got: List<Offset>?) { assertNotNull("no paper found", got); want.zip(got!!).forEach { (a, b) -> assertTrue("$a is not near $b", abs(a.x - b.x) < 0.05f && abs(a.y - b.y) < 0.05f) } }

    @Test fun findsAStraightReceipt() { val q = listOf(Offset(.2f, .15f), Offset(.8f, .15f), Offset(.8f, .85f), Offset(.2f, .85f)); near(q, paper(picture(q), w, h)) }
    @Test fun findsATiltedReceipt() { val q = listOf(Offset(.25f, .15f), Offset(.85f, .22f), Offset(.75f, .82f), Offset(.15f, .74f)); near(q, paper(picture(q), w, h)) }
    @Test fun ignoresAnEmptyTable() { assertNull(paper(picture(List(4) { Offset(2f, 2f) }), w, h)); assertNull(paper(IntArray(w * h) { 128 }, w, h)) }
    @Test fun ignoresSomethingTiny() = assertNull(paper(picture(listOf(Offset(.45f, .45f), Offset(.6f, .45f), Offset(.6f, .55f), Offset(.45f, .55f))), w, h))
    @Test fun ignoresAWindowAtTheEdge() = assertNull(paper(picture(listOf(Offset(0f, .15f), Offset(.4f, .2f), Offset(.4f, .7f), Offset(0f, .75f))), w, h))
    @Test fun ignoresAWallOfLight() = assertNull(paper(picture(listOf(Offset(0f, 0f), Offset(1f, 0f), Offset(1f, .97f), Offset(0f, .97f))), w, h))
}
