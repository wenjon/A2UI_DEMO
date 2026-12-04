package com.example.a2uidemo

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.AudioFormat
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * App 主入口：渲染页从此 Activity 的 assets 里加载（经 WebViewAssetLoader，用 https 源，
 * 否则 file:// 下 module script 会被 Chromium 判跨域）。解析、上下文、渲染都在 WebView 内，
 * 只有 LLM 推理经 LocalBridge 交给原生 OkHttp。
 *
 * 调试入口：
 *   am start -n com.example.a2uidemo/.LocalHmiActivity --es say "搜索附近的餐厅"
 *   am start -n com.example.a2uidemo/.LocalHmiActivity --es testLlm 1
 *   am start -n com.example.a2uidemo/.LocalHmiActivity --es testWav "a2ui-voice-test.wav"
 *   --es arkBase "http://127.0.0.1:1" 可模拟断网（走兜底层）。
 */
class LocalHmiActivity : Activity() {
    companion object {
        private const val TAG = "A2uiLocal"
        private const val PAGE = "https://appassets.androidplatform.net/assets/renderer/index.html?local=1&fit=1"
        private const val VOICE_PERM = 11
    }

    private lateinit var webView: WebView
    private lateinit var status: TextView
    private lateinit var mic: TextView
    private lateinit var ark: ArkClient
    private lateinit var voice: VoiceController
    private var pendingWav: String? = null
    private var pageReady = false

    private val bridgePost: (String) -> Unit = { code ->
        runOnUiThread { if (::webView.isInitialized) webView.evaluateJavascript(code, null) }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val arkKey = intent.getStringExtra("arkKey") ?: BuildConfig.ARK_API_KEY
        val arkBase = intent.getStringExtra("arkBase") ?: BuildConfig.ARK_BASE_URL
        val arkModel = intent.getStringExtra("arkModel") ?: BuildConfig.ARK_MODEL
        ark = ArkClient(arkKey, arkBase, arkModel)

        val root = FrameLayout(this)

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    Log.i("A2uiWeb", "${message.message()} @${message.lineNumber()}")
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? = loader.shouldInterceptRequest(request.url)

                override fun onReceivedError(
                    view: WebView,
                    request: WebResourceRequest,
                    error: WebResourceError,
                ) {
                    if (request.isForMainFrame) Log.e(TAG, "load failed: ${error.description} ${request.url}")
                }

                override fun onPageFinished(view: WebView, url: String) {
                    Log.i(TAG, "page ready: $url")
                    pageReady = true
                    whenReady()
                }
            }
        }
        webView.addJavascriptInterface(
            LocalBridge(ark, { tier, screen, ms -> showStatus("$tier · $screen · ${ms}ms") }, bridgePost),
            "__A2UI_NATIVE",
        )
        root.addView(webView, FrameLayout.LayoutParams(-1, -1))

        status = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 12f
            setBackgroundColor(0x99000000.toInt())
            setPadding(20, 9, 20, 9)
            text = "本地解析初始化…"
        }
        root.addView(status, FrameLayout.LayoutParams(-2, -2).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            topMargin = 10
        })

        val micBg = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(0xCC1E88E5.toInt())
            setStroke(3, 0x66FFFFFF)
        }
        mic = TextView(this).apply {
            text = "🎤"
            textSize = 30f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            background = micBg
            setOnTouchListener { _, event ->
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        if (!hasMicPermission()) {
                            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), VOICE_PERM)
                            showStatus("需要麦克风权限")
                        } else if (!voice.isReady()) {
                            showStatus("语音模型还在准备…")
                        } else {
                            voice.start()
                            mic.text = "🔴"
                            showStatus("正在听…")
                        }
                        true
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                        mic.text = "🎤"
                        if (voice.isReady()) {
                            val text = voice.stop()
                            if (text.isBlank()) {
                                showStatus("没听清，再说一次")
                            } else {
                                showStatus("识别：$text")
                                runSay(text)
                            }
                        }
                        true
                    }
                    else -> false
                }
            }
        }
        root.addView(mic, FrameLayout.LayoutParams(124, 124).apply {
            gravity = Gravity.BOTTOM or Gravity.END
            rightMargin = 40
            bottomMargin = 40
        })
        setContentView(root)

        intent.getStringExtra("testLlm")?.let { runSelfTestLlm() }
        intent.getStringExtra("testWav")?.let { pendingWav = it }

        voice = VoiceController(
            this,
            onReady = {
                runOnUiThread {
                    if (pendingWav != null) runWavTest(pendingWav!!)
                    if (status.text.contains("语音模型还在准备")) showStatus("按住麦克风说话")
                }
            },
            onPartial = { text -> runOnUiThread { showStatus("正在听：$text") } },
            onError = { message -> runOnUiThread { showStatus(message) } },
        )
        voice.load()

        Log.i(TAG, "loading $PAGE")
        webView.loadUrl(PAGE)
    }

    override fun onNewIntent(intent: android.content.Intent?) {
        super.onNewIntent(intent)
        if (intent != null) setIntent(intent)
        whenReady()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == VOICE_PERM) {
            showStatus(if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) "权限已给，按住说话" else "没有麦克风权限")
        }
    }

    private fun hasMicPermission(): Boolean =
        checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun showStatus(text: String) {
        runOnUiThread { if (::status.isInitialized) status.text = text }
    }

    /** say 文字驱动：等页面和引擎都就绪后再发，避免 am start 立刻调用时引擎还没装好。 */
    private fun whenReady() {
        val say = intent.getStringExtra("say") ?: return
        var attempts = 0
        val probe = object : Runnable {
            override fun run() {
                if (!pageReady) {
                    if (attempts++ < 50) webView.postDelayed(this, 300)
                    return
                }
                webView.evaluateJavascript("typeof window.__a2uiLocal") { result ->
                    if (result.contains("object")) {
                        runSay(say)
                    } else if (attempts++ < 50) {
                        webView.postDelayed(this, 300)
                    } else {
                        showStatus("解析引擎未就绪")
                    }
                }
            }
        }
        webView.postDelayed(probe, 300)
    }

    private fun runSay(text: String) {
        val code = "window.__a2uiLocal && window.__a2uiLocal.say(${JSONObject.quote(text)})"
        runOnUiThread { webView.evaluateJavascript(code) { shown -> Log.i(TAG, "say=$text → $shown") } }
    }

    private fun runSelfTestLlm() {
        val messages = """[{"role":"user","content":"只回复两个字：收到"}]"""
        // 自检不要求 JSON（Ark 的 json_object 模式要求提示词里出现 json 字样）。
        ark.chat("self-test", messages, """{"jsonMode":false}""") { result ->
            Log.i("A2uiArk", "self-test ok=${result.ok} content=${result.content} error=${result.error}")
        }
    }

    /** WAV 自检：直接用 assets 里的 16k/16bit/mono 中文语音喂 Vosk，验证模型/解码链路。 */
    private fun runWavTest(name: String) {
        Thread {
            try {
                val modelDir = File(getExternalFilesDir(null), "model/vosk-model-small-cn-0.22")
                val model = Model(modelDir.absolutePath)
                val bytes = assets.open("test/$name").readBytes()
                val dataOffset = wavDataOffset(bytes)
                val rate = ByteBuffer.wrap(bytes, 24, 4).order(ByteOrder.LITTLE_ENDIAN).int
                val channels = ByteBuffer.wrap(bytes, 22, 2).order(ByteOrder.LITTLE_ENDIAN).short
                val bits = ByteBuffer.wrap(bytes, 34, 2).order(ByteOrder.LITTLE_ENDIAN).short
                Log.i("A2uiAsr", "wav header rate=$rate channels=$channels bits=$bits dataOffset=$dataOffset")
                if (rate != 16000 || channels.toInt() != 1 || bits.toInt() != 16) {
                    Log.e("A2uiAsr", "wav 必须是 16k/16bit/mono")
                    return@Thread
                }
                val recognizer = Recognizer(model, 16000f)
                val pcm = bytes.copyOfRange(dataOffset, bytes.size)
                recognizer.acceptWaveForm(pcm, pcm.size)
                val json = recognizer.finalResult
                val text = runCatching { JSONObject(json).optString("text") }.getOrDefault(json)
                Log.i("A2uiAsr", "wav=$text")
                recognizer.close()
                model.close()
            } catch (e: Exception) {
                Log.e("A2uiAsr", "wav 测试失败", e)
            }
        }.start()
    }

    /** 从 RIFF 块里找 "data" 的起点；找不到就退回标准 44 字节头。 */
    private fun wavDataOffset(bytes: ByteArray): Int {
        var offset = 12
        while (offset + 8 <= bytes.size) {
            val id = String(bytes, offset, 4, Charsets.US_ASCII)
            val size = ByteBuffer.wrap(bytes, offset + 4, 4).order(ByteOrder.LITTLE_ENDIAN).int
            if (id == "data") return offset + 8
            offset += 8 + size
            if (size <= 0) break
        }
        return 44
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.resumeTimers()
    }

    override fun onPause() {
        webView.pauseTimers()
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        if (::voice.isInitialized) voice.cancel()
        if (::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }
}
