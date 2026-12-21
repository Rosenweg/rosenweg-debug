import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.tasks.KotlinCompile
import java.io.FileInputStream
import java.util.Properties

plugins {
    alias(libs.plugins.android)
    alias(libs.plugins.composeCompiler)
    alias(libs.plugins.detekt)
}

val keystorePropertiesFile: File = rootProject.file("keystore.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(FileInputStream(keystorePropertiesFile))
}

fun hasSigningVars(): Boolean {
    return providers.environmentVariable("SIGNING_KEY_ALIAS").orNull != null &&
        providers.environmentVariable("SIGNING_KEY_PASSWORD").orNull != null &&
        providers.environmentVariable("SIGNING_STORE_FILE").orNull != null &&
        providers.environmentVariable("SIGNING_STORE_PASSWORD").orNull != null
}

base {
    val versionCode = project.property("VERSION_CODE").toString().toInt()
    archivesName = "debug-$versionCode"
}

android {
    namespace = "ch.rosenweg4303.debug"
    compileSdk {
        version = release(project.libs.versions.app.build.compileSDKVersion.get().toInt()) {
            minorApiLevel = project.libs.versions.app.build.compileSDKMinor.get().toInt()
        }
    }

    defaultConfig {
        applicationId = project.property("APP_ID").toString()
        minSdk = project.libs.versions.app.build.minimumSDK.get().toInt()
        targetSdk = project.libs.versions.app.build.targetSDK.get().toInt()
        versionName = project.property("VERSION_NAME").toString()
        versionCode = project.property("VERSION_CODE").toString().toInt()
        // Tunnel-Endpunkt; fuer Tests per -PRW_DEBUG_SERVER=wss://… ueberschreibbar
        val server = (project.findProperty("RW_DEBUG_SERVER") ?: "wss://debug.rosenweg4303.ch/geraet/tunnel").toString()
        buildConfigField("String", "TUNNEL_URL", "\"$server\"")
    }

    signingConfigs {
        if (keystorePropertiesFile.exists()) {
            register("release") {
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
            }
        } else if (hasSigningVars()) {
            register("release") {
                keyAlias = providers.environmentVariable("SIGNING_KEY_ALIAS").get()
                keyPassword = providers.environmentVariable("SIGNING_KEY_PASSWORD").get()
                storeFile = file(providers.environmentVariable("SIGNING_STORE_FILE").get())
                storePassword = providers.environmentVariable("SIGNING_STORE_PASSWORD").get()
            }
        } else {
            logger.warn("Warning: No signing config found. Build will be unsigned.")
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystorePropertiesFile.exists() || hasSigningVars()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    sourceSets {
        getByName("main").java.directories.add("src/main/kotlin")
        getByName("test").java.directories.add("src/test/kotlin")
    }

    compileOptions {
        val v = JavaVersion.valueOf(libs.versions.app.build.javaVersion.get())
        sourceCompatibility = v
        targetCompatibility = v
    }

    dependenciesInfo {
        includeInApk = false
    }

    tasks.withType<KotlinCompile> {
        compilerOptions {
            jvmTarget.set(JvmTarget.fromTarget(project.libs.versions.app.build.kotlinJVMTarget.get()))
            // keine veralteten APIs (Auftrag Stefan 20.12.2026)
            allWarningsAsErrors.set(true)
        }
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = true
        warningsAsErrors = false
        lintConfig = rootProject.file("lint.xml")
    }
}

detekt {
    config.setFrom("$rootDir/detekt.yml")
    buildUponDefaultConfig = true
    allRules = false
}

// patternLockView (ueber Fossify Commons, nur fuer die App-Sperre, die Rosenweg Debug nicht nutzt) zieht die alte
// Support-Bibliothek 25.3.0; deren Toolbar-Attribute verdecken die von AppCompat 1.8 (Fehler beim Ressourcen-Linken).
// Ausschliessen statt Jetifier (veraltet).
configurations.configureEach {
    exclude(group = "com.android.support")
}

dependencies {
    implementation(libs.fossify.commons)
    implementation(libs.rosenweg.cloud)
    implementation(libs.androidx.core)
    implementation(libs.bundles.compose)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.okhttp)
    implementation(libs.libadb)
    implementation(libs.conscrypt)
    implementation(libs.bouncycastle.pkix)
    implementation(libs.bouncycastle.prov)
    debugImplementation(libs.compose.uiTooling.debug)
    testImplementation(libs.junit)
    testImplementation(libs.json)
}

// detekt 1.23.x kennt als --jvm-target hoechstens 22 und laeuft nicht auf JDK 25 (CI: detekt-Job mit JDK 21)
tasks.withType<io.gitlab.arturbosch.detekt.Detekt>().configureEach { jvmTarget = "22" }
tasks.withType<io.gitlab.arturbosch.detekt.DetektCreateBaselineTask>().configureEach { jvmTarget = "22" }
