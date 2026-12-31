# Building the ZScan Android APK

ZScan is built as an **installable Progressive Web App (PWA)** for instant browser & Android home-screen installation, and is pre-configured for **Capacitor** so you can compile a standalone `.apk` file.

## Option 1: Instant Android Install (No Build Needed)

1. Open your deployed ZScan URL in **Chrome on Android**.
2. Tap **Install App** in the top bar or Settings (or Chrome menu **⋮ → Add to Home screen / Install app**).
3. ZScan runs full-screen with its own launcher icon, splash screen, offline cache, and native camera & share sheet access.

---

## Option 2: Compile a Native Android `.apk` (Capacitor)

Prerequisites: **Node.js 20+** and **Android Studio** (with Android SDK & JDK 17).

```bash
# 1. Install dependencies & build the web app
npm install
npm run build

# 2. Install Capacitor & add the Android platform
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android

# 3. Copy the compiled web build into the Android project
npx cap sync android
```

### Add Camera & File Permissions

Inside `android/app/src/main/AndroidManifest.xml`, ensure these permissions are present inside `<manifest>`:

```xml
<uses-permission android:name="android.permission.CAMERA" />
<uses-feature android:name="android.hardware.camera" android:required="false" />
```

### Build the `.apk`

```bash
# Option A: Open in Android Studio
npx cap open android
# Then choose: Build -> Build Bundle(s) / APK(s) -> Build APK(s)

# Option B: Command-line debug APK (Mac/Linux)
cd android && ./gradlew assembleDebug
# Output APK: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Option 3: No-Code Cloud APK (PWABuilder)

1. Deploy the web app to a public HTTPS URL.
2. Visit [pwabuilder.com](https://www.pwabuilder.com), paste your URL, and click **Package for stores → Android → Generate Package**.
3. Download the generated `.apk` / `.aab` bundle directly.
