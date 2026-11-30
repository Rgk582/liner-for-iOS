import { Capacitor } from "@capacitor/core";

// True only inside the native iOS Capacitor shell (WKWebView) — NOT in the web build or
// in Electron. Gates the in-webview wasm signer + edge-header attach so the ordinary web
// build keeps its existing (unsigned-cover / IPC-less) behavior unchanged (R2-09).
export function isNativeIOS(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
}

// Mirrors electron/edge-headers.ts EDGE_HOSTS: the only origins the edge key may be sent to.
const APPROVED_EDGE_HOSTS: ReadonlySet<string> = new Set([
  "api.tryliner.fun",
  "staging.tryliner.fun",
]);

export function isApprovedEdgeOrigin(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && APPROVED_EDGE_HOSTS.has(hostname);
  } catch {
    return false;
  }
}
