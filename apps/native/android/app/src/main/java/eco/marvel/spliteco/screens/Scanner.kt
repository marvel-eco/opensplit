package eco.marvel.spliteco.screens

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.*
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.view.CameraController
import androidx.camera.view.LifecycleCameraController
import androidx.camera.view.PreviewView
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import eco.marvel.spliteco.R
import eco.marvel.spliteco.core.*
import eco.marvel.spliteco.design.*
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import kotlin.math.hypot
import kotlin.math.max
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** Point at a receipt: an outline finds it, holds, and the server reads it. */
@Composable fun Scanner() {
    val s = LocalStore.current; val nav = LocalNav.current; val context = LocalContext.current; val scope = rememberCoroutineScope(); val owner = LocalLifecycleOwner.current
    var allowed by remember { mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) }; var denied by remember { mutableStateOf(false) }
    var photo by remember { mutableStateOf<Bitmap?>(null) }; var jpeg by remember { mutableStateOf(ByteArray(0)) }; var scan by remember { mutableStateOf<Scan?>(null) }; var problem by remember { mutableStateOf<String?>(null) }
    // A picture shared from another app that the server couldn't be asked about. Trying again reads the same one.
    var again by remember { mutableStateOf<Bitmap?>(null) }
    var quad by remember { mutableStateOf<List<Offset>?>(null) }; val flash = remember { Animatable(0f) }

    fun read(b: Bitmap) {
        if (photo != null) return
        photo = b; problem = null
        scope.launch {
            flash.snapTo(0.8f); launch { flash.animateTo(0f, tween(300)) }
            jpeg = withContext(Dispatchers.Default) { val k = minOf(1f, 1600f / max(b.width, b.height)); val small = if (k < 1) Bitmap.createScaledBitmap(b, (b.width * k).toInt(), (b.height * k).toInt(), true) else b; ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 70, it) }.toByteArray() }
            try {
                val r = s.api.send<ScanR>("POST", "/splits/scan", buildJsonObject { put("image", Base64.encodeToString(jpeg, Base64.NO_WRAP)); put("mediaType", "image/jpeg") }).scan
                if (photo !== b) return@launch // Another picture was shared meanwhile.
                if (r.kind == "other") { again = null; Haptics.error(); problem = "That doesn't look like a receipt." } else { Haptics.success(); scan = r }
            } catch (e: ApiError) { if (photo !== b) return@launch; Haptics.error(); problem = e.message }
        }
    }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { u -> if (u != null) scope.launch { val b = withContext(Dispatchers.IO) { runCatching { load(context, u) }.getOrNull() }; if (b != null) read(b) else problem = "That photo couldn't be opened." } }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed = it; denied = !it }
    LaunchedEffect(s.shared) { s.shared?.let { f ->
        val b = withContext(Dispatchers.IO) { runCatching { load(context, android.net.Uri.fromFile(f)) }.getOrNull() }
        s.forgetShared(); photo = null; scan = null
        if (b != null) { again = b; read(b) } else problem = "That picture couldn't be opened."
    } }
    LaunchedEffect(Unit) { if (!allowed && s.shared == null) ask.launch(Manifest.permission.CAMERA) }
    LaunchedEffect(quad != null) { if (quad != null && photo == null) Haptics.tick() }
    fun use(items: Boolean) { nav.scanned = Scanned(scan!!, items, jpeg); nav.back() }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        val p = photo
        // Clear of the caption and the buttons, which would be lost on white paper.
        if (p != null) Image(p.asImageBitmap(), "The receipt", Modifier.fillMaxSize().systemBarsPadding().padding(top = 120.dp, bottom = 228.dp), contentScale = ContentScale.Fit)
        else if (allowed) {
            val worker = remember { Executors.newSingleThreadExecutor() }; val eye = remember { Eye { q, still -> scope.launch { if (photo == null) { quad = q; still?.let(::read) } } } }
            val camera = remember { LifecycleCameraController(context).apply { setEnabledUseCases(CameraController.IMAGE_ANALYSIS); imageAnalysisBackpressureStrategy = ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST; setImageAnalysisAnalyzer(worker, eye) } }
            DisposableEffect(owner) { runCatching { camera.bindToLifecycle(owner) }; onDispose { camera.unbind(); worker.shutdown() } }
            AndroidView({ PreviewView(it).apply { controller = camera; scaleType = PreviewView.ScaleType.FILL_CENTER; implementationMode = PreviewView.ImplementationMode.COMPATIBLE } }, Modifier.fillMaxSize())
            Outline(quad, eye)
        }
        Box(Modifier.fillMaxSize().background(Color.White.copy(alpha = flash.value)))
        Column(Modifier.fillMaxSize().systemBarsPadding().padding(bottom = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Row(Modifier.fillMaxWidth().padding(4.dp)) { RoundButton(R.drawable.ic_close, "Close", tint = Color.White) { nav.back() } }
            val r = scan?.receipt
            val caption = problem ?: r?.let { "${it.items.size} ${if (it.items.size == 1) "item" else "items"}" + (it.totalCents?.let { t -> ", ${t.moneyShort(r.currency ?: Currency.preferred)}" } ?: "") } ?: scan?.summary ?: if (p != null) "Reading the receipt" else if (denied) "SplitEco can't use the camera. Choose a photo, or allow it in Settings." else if (quad != null) "Hold steady" else "Point at the receipt"
            AnimatedContent(caption, label = "caption", transitionSpec = { fadeIn(Motion.fade()) togetherWith fadeOut(Motion.fade()) }) { Text(it, Modifier.padding(horizontal = 24.dp).background(Color.Black.copy(alpha = 0.6f), CircleShape).padding(18.dp, 11.dp).semantics { liveRegion = LiveRegionMode.Polite }, Color.White, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center) }
            Spacer(Modifier.weight(1f))
            Column(Modifier.padding(horizontal = 20.dp).widthIn(max = 520.dp), Arrangement.spacedBy(10.dp)) {
                val got = scan
                if (got != null) {
                    if (r?.items?.isNotEmpty() == true) White("Split by items") { use(true) }
                    White(if (r?.totalCents != null) "Just use the total" else "Use this", true) { use(false) }
                    if (r != null) White("Split it later", true) { s.attempt { s.keepBill(got, jpeg); Haptics.success(); nav.back(); s.say("Kept in Account, Bills") } }
                } else if (problem != null && p != null) White("Try again") { photo = null; problem = null; quad = null; val b = again; if (b != null) read(b) else if (!allowed) ask.launch(Manifest.permission.CAMERA) }
                if (got == null && p == null) White("Choose a photo", true, R.drawable.ic_photo_library) { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
            }
        }
        Toasts(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = 90.dp))
    }
}
@Composable private fun White(text: String, quiet: Boolean = false, icon: Int? = null, onClick: () -> Unit) = Button(onClick, Modifier.fillMaxWidth().heightIn(min = 56.dp), colors = ButtonDefaults.buttonColors(if (quiet) Color.White.copy(alpha = 0.18f) else Color.White, if (quiet) Color.White else Color(0xFF14161A))) { icon?.let { Glyph(it, size = 20.dp); Spacer(Modifier.width(8.dp)) }; Text(text, style = MaterialTheme.typography.titleMedium) }

/** The loose outline, which snaps to the paper's corners once they are found. */
@Composable private fun Outline(quad: List<Offset>?, eye: Eye) {
    val loose = remember { listOf(Offset(0.15f, 0.18f), Offset(0.88f, 0.23f), Offset(0.81f, 0.71f), Offset(0.12f, 0.66f)) }; val to = quad ?: loose
    val pts = to.mapIndexed { i, o -> animateOffsetAsState(o, Motion.zoom(), label = "corner$i") }; val shown by animateFloatAsState(if (quad != null) 1f else 0.35f, Motion.fade(), label = "outline")
    Canvas(Modifier.fillMaxSize().clearAndSetSemantics { }) {
        // The preview fills the screen and crops, so the frame's own space does too.
        val a = eye.aspect; val w = max(size.width, size.height * a); val h = w / a; val dx = (size.width - w) / 2; val dy = (size.height - h) / 2
        val path = Path().apply { pts.forEachIndexed { i, o -> val x = dx + o.value.x * w; val y = dy + o.value.y * h; if (i == 0) moveTo(x, y) else lineTo(x, y) }; close() }
        drawPath(path, CoinLight.copy(alpha = 0.12f * shown)); drawPath(path, CoinLight.copy(alpha = shown), style = Stroke(3.5.dp.toPx(), join = StrokeJoin.Round))
    }
}
private fun load(c: android.content.Context, u: android.net.Uri): Bitmap {
    val src = ImageDecoderCompat.open(c, u); return src
}
private object ImageDecoderCompat {
    fun open(c: android.content.Context, u: android.net.Uri): Bitmap {
        if (android.os.Build.VERSION.SDK_INT >= 28) return ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.contentResolver, u)) { d, info, _ -> d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE; val m = max(info.size.width, info.size.height); if (m > 2400) d.setTargetSampleSize(m / 1600) }
        return c.contentResolver.openInputStream(u)!!.use { BitmapFactory.decodeStream(it)!! }
    }
}

/** Looks for a sheet of paper ten times a second, and takes it once it has been still for 0.8 s. */
private class Eye(val seen: (List<Offset>?, Bitmap?) -> Unit) : ImageAnalysis.Analyzer {
    @Volatile var aspect = 0.75f
    private var last = 0L; private var since = 0L; private var before: List<Offset>? = null; private var taken = false; private var misses = 0
    override fun analyze(image: ImageProxy) { image.use {
        val now = System.currentTimeMillis(); if (taken || now - last < 100) return
        last = now
        val turn = image.imageInfo.rotationDegrees; val plane = image.planes[0]; val w = image.width; val h = image.height; val step = max(w, h) / 160
        val upright = turn % 180 == 0; val gw = (if (upright) w else h) / step; val gh = (if (upright) h else w) / step; val g = IntArray(gw * gh)
        aspect = gw.toFloat() / gh
        for (y in 0 until gh) for (x in 0 until gw) {
            val (sx, sy) = when (turn) { 90 -> y to gw - 1 - x; 180 -> gw - 1 - x to gh - 1 - y; 270 -> gh - 1 - y to x; else -> x to y }
            g[y * gw + x] = plane.buffer.get(sy * step * plane.rowStride + sx * step * plane.pixelStride).toInt() and 0xFF
        }
        val q = paper(g, gw, gh)
        // One missed frame isn't a lost receipt.
        if (q == null) { if (++misses > 3) { before = null; since = 0; seen(null, null) }; return }
        misses = 0
        val moved = before?.zip(q)?.maxOf { (a, b) -> hypot(a.x - b.x, a.y - b.y) } ?: 1f; before = q
        if (moved > 0.03f || since == 0L) since = now
        if (now - since > 800) { taken = true; val b = image.toBitmap(); seen(q, if (turn == 0) b else Bitmap.createBitmap(b, 0, 0, b.width, b.height, Matrix().apply { postRotate(turn.toFloat()) }, true)) } else seen(q, null)
    } }
}
/** The biggest bright shape in a small grey picture, when it is as full as a sheet of paper; its four corners, from the top left, clockwise. */
internal fun paper(g: IntArray, w: Int, h: Int): List<Offset>? {
    // Otsu's cut between paper and table.
    val hist = IntArray(256); g.forEach { hist[it]++ }; val sum = g.sumOf { it.toLong() }.toDouble(); var below = 0; var part = 0.0; var best = 0.0; var cut = 0
    for (t in 0..255) { below += hist[t]; if (below == 0) continue; val above = g.size - below; if (above == 0) break; part += t.toDouble() * hist[t]; val d = part / below - (sum - part) / above; val v = below.toDouble() * above * d * d; if (v > best) { best = v; cut = t } }
    val lo = g.filter { it <= cut }.average(); val hi = g.filter { it > cut }.average(); if (hi - lo < 45) return null
    val mark = BooleanArray(g.size); val stack = IntArray(g.size); var found: IntArray? = null; var most = 0
    for (i in g.indices) if (!mark[i] && g[i] > cut) {
        var n = 1; var area = 0; stack[0] = i; mark[i] = true
        val c = intArrayOf(i, i, i, i) // smallest x+y, biggest x−y, biggest x+y, smallest x−y
        while (n > 0) { val p = stack[--n]; area++; val x = p % w; val y = p / w
            if (x + y < c[0] % w + c[0] / w) c[0] = p; if (x - y > c[1] % w - c[1] / w) c[1] = p; if (x + y > c[2] % w + c[2] / w) c[2] = p; if (x - y < c[3] % w - c[3] / w) c[3] = p
            fun go(q: Int) { if (!mark[q] && g[q] > cut) { mark[q] = true; stack[n++] = q } }
            if (x > 0) go(p - 1); if (x < w - 1) go(p + 1); if (y > 0) go(p - w); if (y < h - 1) go(p + w)
        }
        if (area > most) { most = area; found = c }
    }
    val q = (found ?: return null).map { Offset((it % w + 0.5f) / w, (it / w + 0.5f) / h) }
    var twice = 0f; for (i in 0..3) { val a = q[i]; val b = q[(i + 1) % 4]; twice += a.x * b.y - b.x * a.y }
    val size = kotlin.math.abs(twice) / 2; val full = most.toFloat() / (w * h) / size
    // Wholly in view (a window or a wall runs off the edge), big enough to read, and shaped like its corners say.
    return if (q.all { it.x in 0.015f..0.985f && it.y in 0.015f..0.985f } && size in 0.1f..0.92f && full in 0.75f..1.25f) q else null
}
