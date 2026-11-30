# PLAN — Liner iOS (sideloadable IPA) — rev7 (final)

Host: Claude Code (coordinator + builder). Reviewer: Codex. Final inspector: fresh Codex.
Repo: `/Users/ryan/claude/liner-for-iOS` (fork `Rgk582/liner-for-iOS`, main, mirror of tryliner/desktop @ v2.2.0).
rev4 adds binding implementation contracts for Codex R3-01..R3-09 on top of R2/F dispositions (PLAN-REVIEW-LOG.md). R3 items are implementation-level and are specified here as contracts the builder must honor and the final code inspection must verify on the real code.

## Goal
A **buildable, sideloadable unsigned IPA** of the Liner renderer as a Capacitor iOS app: launches,
signs its own API requests in-webview (ported WASM), routes audio through a native AVQueuePlayer
(background + lockscreen, native-owned transitions), resolves playable streams through a configurable
proxy. Built + released by CI on the fork (no local Xcode).

## Scope reality (read first)
Full locked-screen playback is **native-owned**, not a webview feature, and depends on:
- **(R) resolver proxy** — YouTube needs server-side player eval + PoToken (F1). Mandatory. `proxy/` ships; if undeployed this session, YouTube is unavailable (documented gap).
- **(E) edge/clearance** — API needs `x-liner-edge` (portable) + `cf_clearance` (**not mintable on device**, R2/E). If the edge enforces cf_clearance, signed calls may be rejected on iOS.
- **(D) device + login** — G4 needs Ryan's account + sideload.
- **(L) license** — fork release + unofficial resolver exceed LICENSE 4(b)/4(e) absent upstream written authorization (R2-11). **Accepted by Ryan as his risk; release stays gated on his explicit voice-confirm. No authorization is claimed.**

Authorized fallback (Ryan's trigger): if R/E can't be fully stood up, ship the buildable IPA with
signer + native-audio plumbing + CI, wire R/E behind config, document what blocks full playback.
Never claim "working" past what CI proves.

## Acceptance criteria
- **G1** `pnpm build` green.
- **G2** `pnpm test` green incl.: signer parity (desktop `signRequest` nonce controlled via an injected/factored `signWithNonce`; same method/path/body/timestamp → byte-identical; `setDevSigningSecret(undefined)` in beforeEach; **web and Electron branches tested separately**, R2-09); `NativeAudioElement`/bridge test over the full property+event surface incl. reconciliation.
- **G3** CI produces an **unsigned `.ipa`** on a Release, and the workflow asserts the IPA contains `Payload/App.app/Info.plist`, an arm64 Mach-O executable `Payload/App.app/App`, and `Payload/App.app/public/index.html` (not just an `.app/` dir, R2-10). Release metadata records whether it's the **resolver-enabled** or **YouTube-unavailable fallback** build.
- **G4** (manual, Ryan + device + login via **email/password**; provider OAuth popup is out of scope for G4, R3-08) sideload the **exact CI artifact** → catalog/search load → play a YouTube track → lock → audio continues, lockscreen play/pause/**next** work with JS suspended, and with **≥3 items prepared** (A playing, B,C prepared), lockscreen Next→B then B ending while locked→C **both** advance audibly (R3-01).

## Native playback ownership (R2-01, R2-02, R2-07)
- The Swift **AVQueuePlayer** owns transitions. JS keeps **≥2 prepared successors** enqueued (current + ≥2 ahead) as `{queueRevision, itemId, occurrenceId, url, mime, expiresAt}`. Native advances on item-end without waiting for JS.
- Remote commands (play/pause/next/prev/seek) act on **prepared native items** while JS is suspended; return "unavailable" when the command can't be satisfied (e.g. no prepared next).
- On bridge resume, JS **reconciles** active item + position + status **from native state** (not the reverse); each record is deduplicated by **`(playbackGeneration, seq)`** (R5-01) — not by `occurrenceId`, since a seek keeps the current occurrence — and `occurrenceId` is used only to **attribute played time and finalize history once per occurrence** (so multiple seeks then an end in one replay batch neither discard the completion nor split history). Never re-loads an item native already started. Covers repeat-one, shuffle/queue edits (bump `queueRevision`, invalidate stale prefetch), duplicate track IDs, delayed events.
- Expiry: before enqueuing a prefetched item, JS re-resolves if `expiresAt` is near (mirrors `playerRuntime.ts:1145-1158`). Native rejects an expired item and requests a fresh URL.
- New-track volume: set directly on native (no JS `setTimeout` fade while locked); optional Swift-side fade.

## API header + session policy (R2-03..R2-06)
- One **first-party header policy** applied to every API call site — ordinary requests, token refresh, logout/revoke, and the lyrics SSE — not only the shared HTTP layer. Attaches `x-liner-edge: heldEdgeKey()` on iOS, restricted to **approved HTTPS API origins only** (production/staging hosts, mirroring the Electron allow-list; not arbitrary `getApiBaseUrl` hosts).
- Logout preserves the **credential snapshot** needed to revoke the outgoing session before local state (and the edge key) is cleared; a revocation rejected at the edge is surfaced, not silently dropped.
- Edge-key acquisition is **terminal wrt edge recovery**: `fetchEdgeKey` must not route through edge-recovery such that a blocked 403 joins its own in-flight promise and deadlocks; an edge refusal settles, clears in-flight, and permits a later attempt. Key loads are scoped to the **active auth + service config**; stale completions are discarded; a sign-out that clears the key is not undone by a late `hand()`.

## Transport by call site (R2-06, F9)
Native HTTP (CORS-free) only via an explicit wrapper, per call site, **preserving each site's abort signal + deadline**:
- Native HTTP: API JSON (`fetchWithTimeout`), Innertube JSON (`packages/ytmusic client`), covers — keep timeouts/abort by disposing late native results.
- Keep streaming `fetch` (not native-buffered): lyrics SSE (`lyricsEvents.ts`), `tvSabr`, `streamProbe` (abort after first byte).
- Lyrics SSE additionally needs a credentialed preflight + readable response headers from the iOS origin; if production CORS doesn't allow the Capacitor origin, **record live lyrics as unavailable under the fallback** (don't assume a signature makes it readable).

## Signer (F7/F8/R2-09)
- New `src/shared/signer/wasmSigner.ts` = `crypto.ts` minus Node (`atob`→`Uint8Array`; `TextEncoder`/`TextDecoder` with copied slice; `getRandomValues` nonce; drop dev-secret + clock exports). `signRequest(input, nonce?)` for deterministic tests.
- **Gate both call sites (`requestSigner.ts`, `coverSigner.ts`) on `Capacitor.isNativePlatform()`**, NOT on "non-Electron" — the ordinary web build keeps its current unsigned-cover behavior unchanged. Copy blob → `signerWasm.ts`.
- Non-native-iOS paths (web, Electron) untouched; tested separately.

## Resolver contract (R2-07, R2-08)
- `VITE_STREAM_RESOLVER_URL` (build-time, see CI). Request payload is **explicit + minimal**: `{source, sourceId}` only — validated, no `Track`/`PlayableTrack` spread, no local tracks, no credentials. Response: `{url, mime, expiresAt}`.
- Native-compat filtering happens **within source selection** (prefer AAC/MP4, continue the permitted fallback chain) so an Opus R2 result returned before YouTube (`streamResolver.ts:147-155`) doesn't short-circuit the AAC fallback.
- `proxy/` = stateless Node (youtubei.js + bgutils → progressive AAC URL + mime + expiry). New data-flow recipient recorded in `docs/PRIVACY.md` (R2-08). Configurable host restricted to trusted HTTPS.

## Native audio element + guards (F3/F4/F6/F12)
`src/shared/media/nativeAudio.ts` `NativeAudioElement extends EventTarget` (so `{once:true}` works), duck-typing the full surface; `setSinkId` undefined. `capacitorInit.ts` (first in `main.tsx`) installs it + routes `mediaClock.ts` (`src/features/player/hooks/`) and any `getElementById('liner-audio')` to it when native. On native: force `preferredCodec:'aac'`, reject non-mp4/aac, **disable audio cache / MediaSource-SABR / swapToFullSource / `liner-local:`** (or map local → `file://`), skip `pitchShifter.attach`. Plugin emits timeupdate/durationchange/loadedmetadata/canplay/playing/pause/waiting/ended/error via KVO; handles interruptions + route changes.

## CI (F10, R2-10)
`.github/workflows/ios-ipa.yml`, `macos-15`, pinned `@capacitor/*` + Xcode. Steps: `pnpm i` → `pnpm build` **with `VITE_STREAM_RESOLVER_URL` supplied from a repo variable/workflow input** (embedded at build; absence ⇒ fallback build, tagged in release notes) → `npx cap sync ios` → **run the native XCTest target on an iOS Simulator** (`xcodebuild test -project ios/App/App.xcodeproj -scheme App -destination 'platform=iOS Simulator,name=iPhone 16'`, R4-04) → `xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -sdk iphoneos -archivePath build/App.xcarchive CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" archive` → zip `.../App.app` into `Payload/` → `App.ipa` → **assert Info.plist + arm64 Mach-O `App` + `public/index.html` present**. **Build and publish are split (R3-09):** the build job runs on **`workflow_dispatch` only** (never a `push`/tag trigger, so it can't run unapproved and never collides with the existing `.github/workflows/release.yml` version-tag publisher; if a tag is ever used it's a dedicated `ios-*` namespace). **R6-01 (no public pre-approval artifact):** on this public fork, ordinary CI artifacts are world-readable, so the unsigned IPA is **not** left as a public artifact before approval — build + publish run in **one manually-dispatched, approval-gated job** (Ryan's dispatch + voice-confirm is the approval), with the Release created in that same run and the publish **bound to the run id + IPA SHA-256**; any retained intermediate artifact is access-controlled/short-TTL. (The artifact is an unsigned build of a source-available app; any residual exposure is Ryan's accepted call.) Commit `ios/` incl. plugin + Info.plist. Document the sideload procedure (Feather/AltStore) and use the exact artifact (by digest) for G4.

## Non-goals (accepted losses)
Discord RPC; electron-updater; local-library scan; WebAudio DSP on iOS (pitch/EQ/sink); cf_clearance on device (**E**, documented risk); Keychain auth (**F11**, localStorage downgrade documented); live lyrics if CORS disallows the iOS origin (**R2-06**, documented); code signing; App Store submission; upstream license authorization (**L**, accepted risk).

## Implementation contracts (Codex R3 — binding on builder, verified at code inspection)
- **Unified playback contract (R3-01/R4-01):** native keeps ≥2 prepared successors (A playing, B,C prepared) so Next-then-natural-end both work locked. One contract governs depth + identity (`occurrenceId`) + expiry. Exhaustion: when prepared depth would drop below 1 while JS is suspended, native stops after the last prepared item and posts a "needs refill" event JS services on resume; radio/auto-refill (JS timer, `playerEngine.ts:1526-1554`) is foreground-only on iOS. **Expiry is checked against each prepared item's expected START time, not enqueue time** (supported locked-playback window stated in code): if an item's URL would expire before its turn (e.g. a long lock-screen pause past B's expiry), native does not play it — it stops and posts "needs refresh" for that `occurrenceId`, and JS re-resolves on resume. Verified with the pause-past-expiry case.
- **Transition identity (R3-02/R3-03):** native emits **ordered transition records** `{seq (monotonic), occurrenceId, fromItemId, toItemId, reason: ended|next|prev|seek, playedMs}`. JS applies the **outgoing history event before adopting the incoming item**, then reconciles store state from the snapshot; repeat-one uses a fresh `occurrenceId` per loop so repeated completions of one item are distinct. Native also exposes a **periodic time observer** (not KVO) for position, plus item-scoped `canplay/ended/error`, current-item and readiness changes; `loadedmetadata` carries any deferred seek. The bridge test asserts Swift **produces** these (not just JS consuming injected events).
- **Retain + replay across suspension (R4-02/R5-02):** native **retains unacknowledged records** and, on resume, **replays all records with `seq` > the JS acknowledged cursor** before JS adopts the final snapshot — so an A→B→C that happens entirely while delivery is suspended is recovered in order (each outgoing history event applied with its `playedMs` before the next), not collapsed into a single jump to C. The retained + replayed stream includes **recovery events** (`reason: refresh|refill` with `{queueRevision, occurrenceId}`), not only transitions, so an item that **expires or the queue that exhausts while suspended** (native stopped before a transition) is delivered as a seq'd record and serviced on resume — a resume that finds a stopped snapshot still learns which occurrence needs re-resolution and why. JS maintains an acked-seq cursor; the snapshot carries the latest seq so both agree on the replay boundary. Verified by withholding bridge delivery until resume across both G4 transitions **and** the expiry/exhaustion cases (incl. a queue edit before resume).
- **Native stop-and-clear (R3-04):** a `stopAndClear` native command empties the AVQueuePlayer, clears now-playing metadata, and **invalidates all enqueue requests/snapshots with seq ≤ current**; tied to playback reset + account change; a pending enqueue or transition for the outgoing account is dropped. Native teardown takes precedence over pending enqueue/resume.
- **Auth generation scoping (R3-05/R4-03):** refresh promises/commits are scoped to an **auth generation id**; a refresh begun under account A that resolves after sign-out or an A→B switch is discarded (no token restore). The generation is **carried through ordinary request dispatch, token-rotation retry (`executeRequest.ts:84-99,153-162`), GET dedup (`request.ts:14-22`), and response delivery** — a rotated token is accepted only within the same generation, a late 401 cannot replay a write under account B, and B cannot join A's in-flight read. Logout captures the outgoing credential + edge-key snapshot, revokes with it, and **always completes local sign-out + cache cleanup regardless of the bounded revoke result**; revoke failure is surfaced without leaving the store authenticated. **Bootstrap (R5-03):** `authStore` bootstrap captures its starting generation and checks it before **every** state write — success, fallback, and the generic **error/catch path** (`authStore.ts:103-109`) — so a delayed or cancelled `getMe` (user signed out mid-flight) is a **no-op**, never re-authenticating the store from the captured user. **Sign-out ordering (R6-02):** local sign-out for the outgoing account A is committed **once, before any new login can commit**; A's delayed revoke reporting + cache cleanup are scoped to A and **cannot write auth or playback state once account B is active** (`authStore.ts:165`, `AuthLock.tsx:21-36`) — B signing in during A's pending teardown is never clobbered by A's continuation.
- **Native transport contract (R3-06/R3-07):** the native HTTP wrapper sends the **exact signed body bytes** (no parse/reserialize), exposes **case-insensitive response headers** (Date, edge, ETag), preserves status semantics incl. **204/304 with empty body** (playlist ETag reads, `playlists.ts:79-99`), and honors the caller's timeout+abort. **Destination policy enforced at each redirect hop**: API credentials/edge key never leave approved origins across redirects; the resolver's returned media URL + its redirect targets are validated before AVQueuePlayer opens them.

## Ordered build steps
1. `wasmSigner.ts` + blob copy + `signWithNonce` factor + deterministic parity test (web/Electron branches separate). Proof: `pnpm test`.
2. First-party header policy module + wire `requestSigner`/`coverSigner` (native-gated) + `x-liner-edge` across ordinary/refresh/logout/SSE + edge-key terminal/scoped fixes. Proof: `pnpm build` + tests.
3. Capacitor deps/config + per-host native-HTTP wrapper (abort/deadline preserved) + `npx cap add ios`, commit `ios/`. Proof: `cap sync`.
4. `NativeAudioElement` + `capacitorInit` + `main.tsx` + native codec/cache/MediaSource/local guards + DOM-lookup routing + reconciliation logic. Proof: `pnpm build`, web unchanged, bridge unit test.
5. Swift `LinerAudio` (AVQueuePlayer, native-owned transitions, background, now-playing/remote with suspended-JS semantics, full events, interruptions, retain+replay). **Native XCTest target (R4-04)** exercising time updates, item completion, deferred-seek callback, and transition replay via an injectable player. (CI compiles + runs it.)
6. Resolver hook (`{source,sourceId}`→`{url,mime,expiresAt}`, native-compat selection) + `proxy/` scaffold (stub ok) + PRIVACY.md entry.
7. `.github/workflows/ios-ipa.yml` (SPM, pinned, resolver build-arg, strong IPA assertions, gated release).

## Verification contract
- `pnpm build` → 0, `dist/`.
- `pnpm test` → green incl. `wasmSigner.test.ts` (parity, both branches) + `nativeAudio.test.ts` (surface + reconciliation).
- CI green; **native XCTest target passes** (bridge events, completion, deferred seek, transition replay); `App.ipa`; assertions above pass; release notes mark build variant.
- Manual G4 on device (login + reachable resolver + edge acceptance), incl. locked auto-advance + lockscreen next.

## Remaining risks
- **E / cf_clearance** (high): edge may reject iOS calls despite correct signature + `x-liner-edge`; first device test gates everything.
- **R / resolver** (high, expected): no proxy ⇒ no YouTube.
- **R2-06 lyrics CORS** (medium): live lyrics may be unavailable on iOS origin.
- Native-owned transition correctness (repeat/shuffle/dup-id/expiry) — covered by step 4/5 + tests, device-verified in G4.
- Unsigned `xcodebuild` flags may iterate in CI.
- **L / license** (accepted): release/resolver exceed LICENSE absent upstream authorization; Ryan owns the risk; gated on voice-confirm.
