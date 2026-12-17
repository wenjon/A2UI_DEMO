package com.example.a2uidemo

import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

data class ArkResult(val ok: Boolean, val content: String, val error: String)

/**
 * 远程 Ark 只在这一个类里出现：Key 不进 JS，请求头/超时/错误分类都集中在这里。
 * 用 coding 端点（OpenAI 兼容），关思考，要 JSON 对象。
 */
class ArkClient(
    private val apiKey: String,
    private val baseUrl: String,
    private val model: String,
) {
    private val executor = Executors.newSingleThreadExecutor()
    private val pending = mutableMapOf<String, (ArkResult) -> Unit>()
    private val lock = Any()

    fun chat(id: String, messagesJson: String, optsJson: String, callback: (ArkResult) -> Unit) {
        synchronized(lock) { pending[id] = callback }
        executor.execute {
            val started = System.currentTimeMillis()
            val result = try {
                if (apiKey.isBlank()) throw IllegalStateException("ARK_API_KEY 为空（在 config/a2ui.properties 设置 ark.apiKey）")
                if (baseUrl.isBlank()) throw IllegalStateException("ARK_BASE_URL 为空（在 config/a2ui.properties 设置 ark.baseUrl）")
                if (model.isBlank()) throw IllegalStateException("ARK_MODEL 为空（在 config/a2ui.properties 设置 ark.model）")
                val opts = runCatching { JSONObject(optsJson) }.getOrDefault(JSONObject())
                val payload = JSONObject().apply {
                    put("model", model)
                    put("messages", JSONArray(messagesJson))
                    put("temperature", opts.optDouble("temperature", 0.0))
                    put("max_tokens", opts.optInt("maxTokens", 1200))
                    put("stream", false)
                    if (opts.optBoolean("jsonMode", true)) {
                        put("response_format", JSONObject().put("type", "json_object"))
                    }
                    // 关思考：编码模型默认带 reasoning_content，正文会晚 1s 左右且容易空。
                    put("thinking", JSONObject().put("type", "disabled"))
                }
                val url = URL("${baseUrl.trimEnd('/')}/chat/completions")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 10_000
                    readTimeout = 60_000
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Authorization", "Bearer $apiKey")
                    doOutput = true
                }
                conn.outputStream.use { out ->
                    OutputStreamWriter(out, Charsets.UTF_8).use { it.write(payload.toString()) }
                }
                val code = conn.responseCode
                val bodyText = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                if (code !in 200..299) {
                    ArkResult(false, "", "HTTP $code: ${bodyText.take(200)}")
                } else {
                    val root = JSONObject(bodyText)
                    val content = root.optJSONArray("choices")?.optJSONObject(0)
                        ?.optJSONObject("message")?.optString("content") ?: ""
                    if (content.isBlank()) {
                        ArkResult(false, "", "模型返回空 content")
                    } else {
                        Log.i("A2uiArk", "content=${content.take(180).replace('\n', ' ')}")
                        ArkResult(true, content, "")
                    }                }
            } catch (e: Exception) {
                ArkResult(false, "", e.message ?: e.javaClass.simpleName)
            }
            val ms = System.currentTimeMillis() - started
            Log.i("A2uiArk", "chat ${if (result.ok) "ok" else "fail"} ${ms}ms ${result.error.take(120)}")
            val cb = synchronized(lock) { pending.remove(id) }
            cb?.invoke(result)
        }
    }
}
