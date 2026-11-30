import type { CapacitorConfig } from "@capacitor/cli";

// Liner iOS (Capacitor shell around the existing Vite renderer).
// CapacitorHttp is enabled so fetch/XHR are serviced by native URLSession — bypassing the
// WKWebView CORS wall that otherwise makes cross-origin API calls (capacitor://localhost ->
// api.tryliner.fun) fail as "could not reach the server". KNOWN TRADEOFF (F9/R2-06): the global
// patch buffers responses and can break SSE/streaming/abort sites (lyrics, tvSabr, streamProbe);
// those don't function on iOS yet (no resolver), so this is acceptable as the transport unblock.
// Refine to a per-host wrapper before live lyrics/streaming matter.
const config: CapacitorConfig = {
  appId: "com.rgk582.liner.ios",
  appName: "Liner",
  webDir: "dist",
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
  },
  ios: {
    // The app background while the webview loads; matches the renderer's dark base.
    backgroundColor: "#0b0b0f",
    contentInset: "always",
    // Allow the WKWebView to reach the first-party API over the default capacitor scheme.
    limitsNavigationsToAppBoundDomains: false,
  },
};

export default config;
