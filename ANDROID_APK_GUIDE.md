# Building the ZScan Android APK

ZScan is built as an **installable Progressive Web App (PWA)** and is pre-configured with **Capacitor 8** (plus custom launcher icons, adaptive monochrome icon, splash screen, native PDF save/share, and a GitHub Actions workflow) to build a standalone `.apk`.

## Option 1: Automatic Cloud APK via GitHub Actions (Recommended)

A workflow is included at **`.github/workflows/build-android-apk.yml`**.

1. Push this project to your GitHub repository (`main` or `master`).
2. Open the **Actions** tab → **Build Android APK** (it runs automatically on push, or click **Run workflow** manually).
3. When the run finishes, download the **`ZScan-Android-APK`** artifact containing `ZScan-debug.apk`.
4. Transfer `ZScan-debug.apk` to your Android phone/tablet and tap it to install (allow "Install unknown apps" if prompted).

The workflow automatically:
- Uses **Node.js 22**, **Java 21 (Temurin)**, and **Android SDK 36** (matching Capacitor 8).
- Builds the web app (`npm run build`) and syncs Capacitor (`npx cap add android && npx cap sync android`).
- Replaces every default Capacitor/Gradle icon with ZScan's launcher PNGs (`mipmap-mdpi` through `xxxhdpi`), adaptive VectorDrawable icon (`ic_launcher_background`, `ic_launcher_foreground`, Android 13+ `ic_launcher_monochrome`), and branded `#1E5F4B` splash screens.
- Adds `CAMERA` and `VIBRATE` permissions (with optional camera hardware features so tablets install cleanly) in `AndroidManifest.xml`.

### Optional: Signed Release APK & GitHub Releases

Add these repository secrets under **Settings → Secrets and variables → Actions** to also produce a signed `ZScan-release.apk`:
- `ANDROID_KEYSTORE_BASE64` — base64-encoded `.jks` / `.keystore` file
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

Pushing a tag like `v1.0.0` automatically attaches the built APKs to a GitHub Release.

---

## Option 2: Compile Locally with Capacitor 8

Prerequisites: **Node.js 22+**, **Java 21**, and **Android Studio** (with Android SDK 36).

```bash
npm install
npm run build
npx cap add android
npx cap sync android
python3 scripts/apply-android-branding.py
cd android && ./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Option 3: Instant Android PWA Install (No Build Needed)

1. Open your deployed ZScan URL in **Chrome on Android**.
2. Tap **Install App** in the top bar or Settings (or Chrome menu **⋮ → Add to Home screen / Install app**).
