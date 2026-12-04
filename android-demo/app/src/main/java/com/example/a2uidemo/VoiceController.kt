package com.example.a2uidemo

import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.StorageService
import java.io.File

/**
 * 离线中文识别：模型放在 assets/vosk-model-small-cn-0.22，首次启动解压到 filesDir/model。
 * 录音线程只做一件事：16kHz/16bit/mono PCM 持续喂给 Vosk，松手取 finalResult。
 */
class VoiceController(
    private val context: Context,
    private val onReady: () -> Unit,
    private val onPartial: (String) -> Unit,
    private val onError: (String) -> Unit,
) {
    private var model: Model? = null
    private var recognizer: Recognizer? = null
    private var recorder: AudioRecord? = null
    private var thread: Thread? = null
    private var ready = false

    private val sampleRate = 16000
    private val minBuffer = AudioRecord.getMinBufferSize(
        sampleRate,
        AudioFormat.CHANNEL_IN_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
    ).coerceAtLeast(sampleRate / 2)

    fun isReady(): Boolean = ready && model != null

    /** Vosk StorageService 解到外部 files 目录，源 assets 目录名会多套一层。 */
    private fun modelDir(): File =
        File(context.getExternalFilesDir(null), "model/vosk-model-small-cn-0.22")

    fun load() {
        val dir = modelDir()
        if (File(dir, "am/final.mdl").exists()) {
            Log.i("A2uiAsr", "复用已解压模型 $dir")
            model = Model(dir.absolutePath)
            ready = true
            onReady()
            return
        }
        Log.i("A2uiAsr", "解压语音模型…")
        StorageService.unpack(
            context,
            "vosk-model-small-cn-0.22",
            "model",
            { loaded ->
                model = loaded
                ready = true
                Log.i("A2uiAsr", "语音模型就绪")
                onReady()
            },
            { error ->
                Log.e("A2uiAsr", "语音模型解压失败", error)
                onError("语音模型失败：${error.message}")
            },
        )
    }

    fun start() {
        val loaded = model
        if (loaded == null) {
            onError("语音模型未就绪")
            return
        }
        if (recognizer != null) return
        recognizer = Recognizer(loaded, sampleRate.toFloat())
        val rec = AudioRecord(
            MediaRecorder.AudioSource.MIC,
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            minBuffer * 2,
        )
        recorder = rec
        rec.startRecording()
        thread = Thread {
            val shorts = ShortArray(minBuffer / 2)
            while (rec.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                val n = rec.read(shorts, 0, shorts.size)
                if (n <= 0) continue
                val bytes = ByteArray(n * 2)
                for (i in 0 until n) {
                    val s = shorts[i].toInt()
                    bytes[i * 2] = (s and 0xFF).toByte()
                    bytes[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
                }
                val accepted = recognizer?.acceptWaveForm(bytes, bytes.size) ?: false
                if (accepted) {
                    val partial = recognizer?.partialResult ?: ""
                    if (partial.isNotBlank()) {
                        val text = runCatching { JSONObject(partial).optString("partial") }.getOrDefault("")
                        if (text.isNotBlank()) onPartial(text)
                    }
                }
            }
        }.apply { isDaemon = true; start() }
    }

    fun stop(): String {
        recorder?.let { rec ->
            runCatching { rec.stop() }
            rec.release()
        }
        recorder = null
        thread?.join(400)
        thread = null
        val json = recognizer?.finalResult ?: ""
        recognizer?.close()
        recognizer = null
        val text = runCatching { JSONObject(json).optString("text") }.getOrDefault("")
        Log.i("A2uiAsr", "final=$text")
        return text.trim()
    }

    fun cancel() {
        recorder?.let { rec ->
            runCatching { rec.stop() }
            rec.release()
        }
        recorder = null
        recognizer?.close()
        recognizer = null
    }
}
