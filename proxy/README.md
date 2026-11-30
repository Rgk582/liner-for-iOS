# Liner iOS stream-resolver proxy

Stateless resolver the iOS app calls when `VITE_STREAM_RESOLVER_URL` is set. It exists because
in-webview YouTube resolution depends on Electron-only bridges (`youtubePlayerEval`,
`mintPoToken`) that don't exist on iOS. The proxy runs the extraction server-side and returns a
**ready-to-play progressive AAC URL** the phone streams directly via native AVPlayer.

Keep it separate from the app repo's build/release — it is **not** bundled in the IPA and the
IPA only needs the deployed URL baked in at build time.

## Contract

`POST /resolve`  body: `{ "trackId": "<opaque app track id>" }`
→ `200 { "url": "<https progressive AAC url>", "mime": "audio/mp4; codecs=\"mp4a.40.2\"", "expiresAt": "<ISO8601 | epoch ms | null>" }`
→ non-2xx on failure (the app falls back to in-webview resolution, which will usually fail for YouTube on iOS).

Requirements:
- Return an **AAC/MP4 progressive** URL (AVPlayer cannot play Opus/WebM). Prefer itag 140/139.
- Include `expiresAt` so the app can re-resolve before a prepared URL goes stale.
- Set CORS to allow the Capacitor origin (`capacitor://localhost`) or front it so the app's fetch succeeds.
- Accept only the minimal `{trackId}` payload; never log it with PII. See `docs/PRIVACY-ios.md`.

## Status: STUB

`server.mjs` implements the HTTP contract + CORS but returns `501` until the youtubei.js +
bgutils (PoToken) extraction is filled in. This is the weekly-rotating piece; wire real
extraction here and redeploy without touching the IPA.

## Run
```
cd proxy && npm i && node server.mjs   # PORT env, default 8787
```
