package com.example.a2uidemo

import android.util.Log
import android.webkit.JavascriptInterface
import org.json.JSONObject

/** WebView ↔ 原生桥：chat 是模型调用，status 把解析结果回给状态条。 */
class LocalBridge(
    private val ark: ArkClient,
    private val onStatus: (tier: String, screen: String, ms: Long) -> Unit,
    private val post: (String) -> Unit,
) {
    @JavascriptInterface
    fun chat(id: String, messagesJson: String, optsJson: String) {
        ark.chat(id, messagesJson, optsJson) { result ->
            val payload = JSONObject()
                .put("ok", result.ok)
                .put("content", result.content)
                .put("error", result.error)
            val code = "window.__a2uiLlmDone && window.__a2uiLlmDone(${JSONObject.quote(id)}, ${JSONObject.quote(payload.toString())})"
            post(code)
        }
    }

    @JavascriptInterface
    fun status(tier: String, screen: String, ms: Long) {
        onStatus(tier, screen, ms)
    }

    @JavascriptInterface
    fun log(level: String, message: String) {
        Log.i("A2uiWeb", "[$level] $message")
    }
}
