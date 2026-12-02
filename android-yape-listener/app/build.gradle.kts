import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val localProps = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

fun propOrEnv(key: String, defaultValue: String = ""): String {
    return (localProps.getProperty(key) ?: System.getenv(key) ?: defaultValue).trim()
}

android {
    namespace = "com.acicalados.yapelistener"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.acicalados.yapelistener"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField(
            "String",
            "DEFAULT_INGEST_URL",
            "\"${propOrEnv("YAPE_INGEST_URL", "https://ydvqzgyhymjgbyfkxqhd.supabase.co/functions/v1/yape-ingest")}\""
        )
        buildConfigField(
            "String",
            "DEFAULT_API_KEY",
            "\"${propOrEnv("YAPE_API_KEY", "")}\""
        )
        buildConfigField(
            "String",
            "DEFAULT_PHONE",
            "\"${propOrEnv("YAPE_DEFAULT_PHONE", "991044301")}\""
        )
    }

    signingConfigs {
        if (keystoreProps.containsKey("storeFile")) {
            create("release") {
                val storePath = keystoreProps.getProperty("storeFile")
                storeFile = if (storePath.startsWith("../")) {
                    file(storePath)
                } else {
                    rootProject.file(storePath)
                }
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfigs.findByName("release")?.let {
                signingConfig = it
            }
        }
        debug {
            applicationIdSuffix = ".debug"
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.constraintlayout:constraintlayout:2.0.1")

    testImplementation("junit:junit:4.13.2")
}
