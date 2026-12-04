import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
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

        // Key 只经 local.properties → BuildConfig，不进 assets/JS/日志。
        val arkKey = localProps.getProperty("arkApiKey") ?: ""
        buildConfigField("String", "ARK_API_KEY", "\"$arkKey\"")
        buildConfigField("String", "ARK_BASE_URL", "\"https://ark.cn-beijing.volces.com/api/coding/v3\"")
        buildConfigField("String", "ARK_MODEL", "\"deepseek-v4.1-flash\"")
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
