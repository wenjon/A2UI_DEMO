import java.io.File
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun readProperties(file: File): Properties = Properties().apply {
    if (file.exists()) file.inputStream().use { load(it) }
}

fun mergeProperties(vararg files: File): Properties {
    val merged = Properties()
    for (file in files) {
        val props = readProperties(file)
        for ((key, value) in props) {
            merged.setProperty(key.toString(), value.toString())
        }
    }
    return merged
}

fun configString(props: Properties, key: String, envName: String, fallback: String = ""): String {
    val envValue = System.getenv(envName)?.trim().orEmpty()
    if (envValue.isNotEmpty()) return envValue
    val value = props.getProperty(key)?.trim().orEmpty()
    return value.ifEmpty { fallback }
}

fun buildConfigString(value: String): String =
    "\"" + value
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("\n", "\\n")
        .replace("\r", "\\r") + "\""

val repoRootDir = rootProject.projectDir.parentFile
val explicitConfig = (
    System.getenv("A2UI_CONFIG_FILE")
        ?: (project.findProperty("a2ui.config") as String?)
        ?: ""
    ).trim()
val configProps = mergeProperties(
    File(repoRootDir, "config/a2ui.example.properties"),
    if (explicitConfig.isNotEmpty()) File(explicitConfig) else File(repoRootDir, "config/a2ui.properties"),
)
val localProps = readProperties(rootProject.file("local.properties"))

val arkKey = configString(configProps, "ark.apiKey", "A2UI_ARK_API_KEY").ifEmpty {
    localProps.getProperty("arkApiKey")?.trim().orEmpty()
}
val arkBase = configString(configProps, "ark.baseUrl", "A2UI_ARK_BASE").ifEmpty {
    localProps.getProperty("arkBaseUrl")?.trim().orEmpty()
}.trimEnd('/')
val arkModel = configString(configProps, "ark.model", "A2UI_ARK_MODEL").ifEmpty {
    localProps.getProperty("arkModel")?.trim().orEmpty()
}

android {
    namespace = "com.example.a2uidemo"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "com.example.a2uidemo"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"

        // 模型 API / Key 从 config/a2ui.properties 读取（示例文件提供默认端点），
        // 环境变量可覆盖；兼容旧的 local.properties arkApiKey。Key 只进 BuildConfig，不进 assets/JS/日志。
        if (arkKey.isBlank()) {
            logger.warn("A2UI: ark.apiKey 未配置，App 仍可离线演示；请在 config/a2ui.properties 设置 ark.apiKey")
        }
        if (arkBase.isBlank() || arkModel.isBlank()) {
            logger.warn("A2UI: ark.baseUrl / ark.model 未配置，请检查 config/a2ui.properties")
        }
        buildConfigField("String", "ARK_API_KEY", buildConfigString(arkKey))
        buildConfigField("String", "ARK_BASE_URL", buildConfigString(arkBase))
        buildConfigField("String", "ARK_MODEL", buildConfigString(arkModel))
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
        // Vosk 的 native 库和 65MB 模型不要被压缩两次；debug 包保持可安装。
        jniLibs.useLegacyPackaging = false
    }
}

dependencies {
    // 离线中文语音识别（模型在 assets/vosk-model-small-cn-0.22）。
    implementation("com.alphacephei:vosk-android:0.3.75")
    // WebViewAssetLoader：用 https://appassets.androidplatform.net 提供 assets，
    // 因为 file:// 下 module script 会被 Chromium 判跨域而拒绝加载。
    implementation("androidx.webkit:webkit:1.12.1")
}
