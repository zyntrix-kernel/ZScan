// Capacitor configuration for packaging ZScan's web build into a native Android APK.
// See ANDROID_APK_GUIDE.md for the exact one-time build commands.
const config = {
  appId: 'app.zscan.scanner',
  appName: 'ZScan',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#1e5f4b',
      showSpinner: false,
    },
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
