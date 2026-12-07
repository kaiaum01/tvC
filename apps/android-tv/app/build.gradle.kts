plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val defaultServerUrl = "https://ais-pre-aqghsmwkm5sch6udguw3ws-514714113058.us-west2.run.app/tv"
val configuredUrl = (project.findProperty("TELACAST_TV_URL") as String?)?.trim()
    ?.takeIf { it.startsWith("http://") || it.startsWith("https://") }
    ?: defaultServerUrl

android {
    namespace = "com.telacast.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.telacast.tv"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "TELACAST_TV_URL", "\"${configuredUrl.replace("\"", "")}\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
}
