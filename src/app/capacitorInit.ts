import { registerPlugin } from "@capacitor/core";
import { NativeAudioElement } from "@/shared/media/nativeAudio";
import { LinerAudio } from "@/shared/media/linerAudioPlugin";
import { isNativeIOS } from "@/shared/platform/native";

interface ClearanceProbePlugin {
  earnClearance(opts?: { origin?: string; probe?: string }): Promise<{
    clearanceEarned: boolean;
    cookieNames: string[];
    probeStatus: number;
    pastWall: boolean;
    kind: string;
    snippet: string;
  }>;
}
const ClearanceProbe = registerPlugin<ClearanceProbePlugin>("ClearanceProbe");

// TEMP path-1 diagnostic: once per launch, try to earn cf_clearance via a hidden WKWebView and
// probe the music API, then show the verdict in a dialog. Remove once path 1 is decided.
function runClearanceProbe(): void {
  setTimeout(() => {
    void ClearanceProbe.earnClearance()
      .then((r) => {
        window.alert(
          `cf_clearance earned: ${r.clearanceEarned}\n` +
            `past Cloudflare wall: ${r.pastWall}\n` +
            `probe HTTP ${r.probeStatus} (${r.kind})\n` +
            `cookies: ${r.cookieNames.join(", ") || "none"}\n` +
            `body: ${r.snippet}`,
        );
      })
      .catch((e) => window.alert(`clearance probe failed: ${String(e)}`));
  }, 4000);
}

// Install the native-backed audio element BEFORE the player engine loads, so playerRuntime's
// constructor (which checks window.__liner_audio first) drives native AVQueuePlayer instead of
// a webview <audio>. Also routes lockscreen/headset next/prev into the engine. No-op off native.
export function installNativeAudio(): void {
  if (!isNativeIOS()) return;

  (window as Window & { __liner_audio?: unknown }).__liner_audio =
    new NativeAudioElement();

  runClearanceProbe();

  void LinerAudio.addListener("remotecommand", ({ command }) => {
    void import("@/features/player/engine/playerEngine").then(
      ({ playerEngine }) => {
        if (command === "next") void playerEngine.skipNext();
        else void playerEngine.skipPrevious();
      },
    );
  });
}
