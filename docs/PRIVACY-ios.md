# iOS build — data flow additions

The iOS (Capacitor) build adds one external data recipient beyond the desktop app's official
services, active only when configured:

## Stream-resolver proxy (opt-in, `VITE_STREAM_RESOLVER_URL`)
- When set, the app sends `POST {trackId}` (a single opaque app track id) to the configured
  resolver to obtain a playable AAC URL. **Only** `trackId` is sent.
- Not sent: `Track` objects, titles/artists, account credentials/tokens, the edge key, or any
  local-file tracks (local playback never uses the proxy).
- When unset, no such request is made and YouTube tracks don't resolve on iOS.
- The resolver must be a trusted HTTPS endpoint the operator controls.

## Unchanged from desktop
API requests still go to the official `*.tryliner.fun` services, now signed in-webview by the
ported wasm signer with `x-liner-edge` attached (approved origins only). No new recipients there.

## Known downgrades on iOS
- Auth tokens live in WKWebView `localStorage` (not a Keychain-backed store); eviction under
  storage pressure can sign the user out.
- `cf_clearance` is not minted on-device; if the edge enforces it, signed API calls may be rejected.
