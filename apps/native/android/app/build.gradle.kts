import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

android {
    namespace = "eco.marvel.spliteco"
    compileSdk = 37
    defaultConfig {
        applicationId = "eco.marvel.spliteco"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
        // Firebase, for push: what its Gradle plugin would make, but also in the .dev builds, whose ID Firebase doesn't know.
        // Without the file (kept out of git) the app builds, and push stays off.
        val firebase = file(providers.gradleProperty("googleServices").getOrElse("google-services.json"))
        if (firebase.exists()) {
            @Suppress("UNCHECKED_CAST") val config = JsonSlurper().parse(firebase) as Map<String, Any>
            @Suppress("UNCHECKED_CAST") val project = config["project_info"] as Map<String, String>
            @Suppress("UNCHECKED_CAST") val client = (config["client"] as List<Map<String, Any>>).first { ((it["client_info"] as Map<String, Any>)["android_client_info"] as Map<String, String>)["package_name"] == applicationId }
            @Suppress("UNCHECKED_CAST") val key = (client["api_key"] as List<Map<String, String>>).first().getValue("current_key")
            resValue("string", "google_app_id", (client["client_info"] as Map<*, *>)["mobilesdk_app_id"] as String)
            resValue("string", "gcm_defaultSenderId", project.getValue("project_number"))
            resValue("string", "project_id", project.getValue("project_id"))
            resValue("string", "google_api_key", key)
        }
        buildConfigField("String", "API_BASE", "\"https://opensplit-api-edge-prod.cookpool.workers.dev\"")
    }
    buildTypes {
        debug {
            // Installs beside the released app, and talks to apps/native/dev/local-api.mjs on this computer.
            applicationIdSuffix = ".dev"
            buildConfigField("String", "API_BASE", "\"${providers.gradleProperty("apiBase").getOrElse("http://10.0.2.2:8787")}\"")
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
        // The optimised app against the local API, to judge smoothness: ./build.sh :app:assembleSmooth
        create("smooth") {
            initWith(getByName("release"))
            applicationIdSuffix = ".dev"
            signingConfig = signingConfigs.getByName("debug")
            buildConfigField("String", "API_BASE", "\"${providers.gradleProperty("apiBase").getOrElse("http://10.0.2.2:8787")}\"")
        }
    }
    buildFeatures { compose = true; buildConfig = true; resValues = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17; isCoreLibraryDesugaringEnabled = false }
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.09.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.animation:animation")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.navigation:navigation-compose:2.10.2")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.camera:camera-camera2:1.7.0")
    implementation("androidx.camera:camera-view:1.7.0")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("androidx.browser:browser:1.10.0")
    implementation("androidx.work:work-runtime:2.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    // Draws the code on a payment card.
    implementation("com.google.zxing:core:3.5.3")
    implementation("com.google.firebase:firebase-messaging:26.0.3")
    testImplementation("junit:junit:4.13.2")
}
