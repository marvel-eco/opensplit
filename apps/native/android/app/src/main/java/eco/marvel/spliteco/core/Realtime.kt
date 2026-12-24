package eco.marvel.spliteco.core

import kotlin.math.min
import kotlin.random.Random
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/**
 * The live channel (realtime-sync epic): any change by anyone you split with
 * arrives here and the app catches up. Same protocol as lib/realtime.ts.
 */
class Realtime(private val http: OkHttpClient, base: String, private val token: String, private val scope: CoroutineScope, private val changed: () -> Unit) {
    private val url = "$base/v1/realtime"
    private var job: Job? = null
    @Volatile private var lastSeq: Int? = null

    fun start() {
        if (job?.isActive == true) return
        job = scope.launch {
            var attempt = 0
            while (isActive) {
                attempt = if (listen()) 0 else attempt + 1
                delay((min(30.0, Math.pow(2.0, attempt.toDouble())) * Random.nextDouble(0.5, 1.0) * 1000).toLong())
            }
        }
    }
    fun stop() { job?.cancel(); job = null }

    /** One connection, until it drops. True when it got as far as a message. */
    private suspend fun listen(): Boolean {
        val done = CompletableDeferred<Unit>()
        var opened = false
        val ws = http.newWebSocket(Request.Builder().url(url).header("Sec-WebSocket-Protocol", "spliteco, $token").build(), object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                opened = true
                val m = runCatching { json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return
                val seq = m["seq"]?.jsonPrimitive?.intOrNull
                val missed = if (m["type"]?.jsonPrimitive?.contentOrNull == "hello") lastSeq?.let { (seq ?: 0) > it } ?: false else true
                if (seq != null) lastSeq = seq
                if (missed) scope.launch { changed() }
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null); done.complete(Unit) }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { done.complete(Unit) }
        })
        val beat = scope.launch { while (isActive) { delay(25_000); ws.send("ping") } }
        try { done.await() } finally { beat.cancel(); ws.cancel() }
        return opened
    }
}
