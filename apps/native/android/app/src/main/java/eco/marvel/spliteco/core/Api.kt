package eco.marvel.spliteco.core

import eco.marvel.spliteco.BuildConfig
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Status 0 is the phone's side: no network, or too slow. */
class ApiError(val code: String, override val message: String, val status: Int) : Exception(message)

val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

/** The edge API. One envelope in, one envelope out, as the web client speaks it. */
class Api {
    val base = BuildConfig.API_BASE
    val http: OkHttpClient = OkHttpClient.Builder().callTimeout(20, TimeUnit.SECONDS).build()
    @Volatile var token: String? = null
    @Volatile var org: String? = null
    /** Read-your-writes: the newest D1 bookmark goes back with every request. */
    @Volatile private var bookmark: String? = null

    fun forget() { token = null; org = null; bookmark = null }

    suspend inline fun <reified T> get(path: String, query: Map<String, String> = emptyMap()): T = decode(call("GET", path, query, null, null))
    suspend inline fun <reified T> send(method: String, path: String, body: JsonObject, key: String = UUID.randomUUID().toString()): T = decode(call(method, path, emptyMap(), body, key))
    suspend fun run(method: String, path: String, body: JsonObject? = null, key: String = UUID.randomUUID().toString()) { call(method, path, emptyMap(), body, key) }

    suspend inline fun <reified T> decode(text: String): T = withContext(Dispatchers.Default) {
        json.decodeFromJsonElement<T>(json.parseToJsonElement(text).jsonObject.getValue("data"))
    }

    suspend fun call(method: String, path: String, query: Map<String, String>, body: JsonElement?, key: String?): String {
        // "/splits/…" paths belong to your own space.
        val url = (base + if (path.startsWith("/splits")) "/v1/organizations/$org$path" else path).toHttpUrl().newBuilder()
            .apply { query.forEach { (k, v) -> addQueryParameter(k, v) } }.build()
        val payload = body?.toString()?.toRequestBody("application/json".toMediaType()) ?: if (method == "POST") "{}".toRequestBody("application/json".toMediaType()) else null
        val r = Request.Builder().url(url).method(method, payload).apply {
            token?.let { header("authorization", "Bearer $it") }
            key?.let { header("Idempotency-Key", it) }
            bookmark?.let { header("x-d1-bookmark", it) }
        }.build()
        val res = try { http.newCall(r).await() } catch (e: IOException) {
            if (e is java.io.InterruptedIOException) throw ApiError("timeout", "That took too long. Try again.", 0)
            throw ApiError("offline", "You're offline. Check your connection and try again.", 0)
        }
        return withContext(Dispatchers.IO) {
            res.use {
                val text = try { it.body.string() } catch (_: IOException) { throw ApiError("offline", "The connection dropped. Try again.", 0) }
                it.header("x-d1-bookmark")?.let { b -> if (b > (bookmark ?: "")) bookmark = b }
                if (!it.isSuccessful) {
                    val e = runCatching { json.parseToJsonElement(text).jsonObject.getValue("error").jsonObject }.getOrNull()
                    throw ApiError(e?.get("code")?.jsonPrimitive?.content ?: "http_${it.code}", e?.get("message")?.jsonPrimitive?.content ?: "Something went wrong. Try again.", it.code)
                }
                text
            }
        }
    }
}

private suspend fun Call.await(): Response = suspendCancellableCoroutine { c ->
    c.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) { if (!c.isCancelled) c.resumeWithException(e) }
        override fun onResponse(call: Call, response: Response) { c.resume(response) { _, r, _ -> r.close() } }
    })
}
