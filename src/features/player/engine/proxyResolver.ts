import { isNativeIOS } from "@/shared/platform/native";
import { log } from "@/shared/utils/logger";
import type { PlayableTrack, UrlPlaybackStream } from "./playbackStream";

// Optional stream-resolver proxy for native iOS. In-webview YouTube resolution needs Electron
// bridges (youtubePlayerEval / mintPoToken) that don't exist on iOS, so when a resolver is
// configured the phone asks it for a ready-to-play progressive AAC URL and streams it directly
// via the native AVPlayer. Configurable so the (weekly-rotating) extraction can be hot-patched
// server-side without reshipping the IPA. Payload is minimal (trackId only) — no Track object,
// no credentials, no local files (see docs/PRIVACY-ios.md).
const RESOLVER_URL =
  (import.meta.env.VITE_STREAM_RESOLVER_URL as string | undefined)?.trim() || "";

export function proxyResolverEnabled(): boolean {
  return isNativeIOS() && RESOLVER_URL.length > 0;
}

interface ProxyResponse {
  url: string;
  mime?: string;
  codec?: string;
  expiresAt?: string | number | null;
}

function toExpiryMs(v: ProxyResponse["expiresAt"]): number | null {
  if (v == null) return null;
  const ms = typeof v === "number" ? v : new Date(v).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export async function resolveViaProxy(
  track: PlayableTrack,
  signal?: AbortSignal,
): Promise<UrlPlaybackStream> {
  const res = await fetch(RESOLVER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trackId: track.id }),
    signal,
  });
  if (!res.ok) throw new Error(`resolver ${res.status}`);
  const data = (await res.json()) as ProxyResponse;
  if (!data?.url) throw new Error("resolver returned no url");
  log("cyan", "playback", `resolved via proxy for "${track.title}"`);
  return {
    url: data.url,
    mimeType: data.mime ?? 'audio/mp4; codecs="mp4a.40.2"',
    codec: data.codec ?? "aac",
    bitrate: 0,
    source: "youtube",
    expiresAtMs: toExpiryMs(data.expiresAt),
  };
}
