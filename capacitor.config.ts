import type { CapacitorConfig } from '@capacitor/cli';

// Capacitor configuration for packaging ZScan's web build into a native Android APK.
// Automated builds run via .github/workflows/build-android-apk.yml; see ANDROID_APK_GUIDE.md for details.
const config: CapacitorConfig = {
  appId: 'app.zscan.scanner',
  appName: 'ZScan',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 1200,
      backgroundColor: '#1e5f4b',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      backgroundColor: '#1e5f4b',
      style: 'DARK',
      overlaysWebView: false,
    },
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
