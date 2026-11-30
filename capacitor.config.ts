import type { CapacitorConfig } from "@capacitor/cli";

// Liner iOS (Capacitor shell around the existing Vite renderer).
// NOTE: CapacitorHttp is intentionally NOT globally enabled (F9/R2-06): a global fetch
// patch buffers responses and breaks the app's SSE / streaming / abort call sites
// (lyrics, tvSabr, streamProbe). Native (CORS-free) HTTP is applied per-call-site via an
// explicit wrapper over CapacitorHttp.request() for API + innertube JSON only.
const config: CapacitorConfig = {
  appId: "com.rgk582.liner.ios",
  appName: "Liner",
  webDir: "dist",
  ios: {
    // The app background while the webview loads; matches the renderer's dark base.
    backgroundColor: "#0b0b0f",
    contentInset: "always",
    // Allow the WKWebView to reach the first-party API over the default capacitor scheme.
    limitsNavigationsToAppBoundDomains: false,
  },
};

export default config;
