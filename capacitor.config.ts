import { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.andrew.tailorapp",
  appName: "أندرو",
  webDir: "dist",
  server: {
    androidScheme: "https",
    cleartext: true,
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    Keyboard: {
      resize: "body",
      style: "dark",
      resizeOnFullScreen: true,
    },
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: true,
      backgroundColor: "#0f172a",
      androidSplashResourceName: "splash",
      androidScaleType: "CENTER_CROP",
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: "DARK",
      backgroundColor: "#0f172a",
      overlaysWebView: true,
    },
    LocalNotifications: {
      smallIcon: "ic_launcher",
      iconColor: "#f59e0b",
      sound: "beep.wav",
    },
    GoogleAuth: {
      scopes: [
        "openid",
        "profile",
        "email",
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/gmail.send",
      ],
      serverClientId:
        "1024613520156-6ovigofm95r79b0ukf600gvla08loqdf.apps.googleusercontent.com",
      androidClientId:
        "1024613520156-j6i5smgghkvtadjrtqobj88bhci7esi8.apps.googleusercontent.com",
      ...(process.env.VITE_GOOGLE_IOS_CLIENT_ID
        ? { iosClientId: process.env.VITE_GOOGLE_IOS_CLIENT_ID }
        : {}),
      forceCodeForRefreshToken: true,
    },
  },
  ios: {
    contentInset: "never",
    preferredContentMode: "mobile",
    allowsLinkPreview: false,
    scrollEnabled: true,
    backgroundColor: "#0f172a",
    limitsNavigationsToAppBoundDomains: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: process.env.NODE_ENV === "development",
  },
};

export default config;
