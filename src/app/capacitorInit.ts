import { NativeAudioElement } from "@/shared/media/nativeAudio";
import { LinerAudio } from "@/shared/media/linerAudioPlugin";
import { isNativeIOS } from "@/shared/platform/native";

// Install the native-backed audio element BEFORE the player engine loads, so playerRuntime's
// constructor (which checks window.__liner_audio first) drives native AVQueuePlayer instead of
// a webview <audio>. Also routes lockscreen/headset next/prev into the engine. No-op off native.
export function installNativeAudio(): void {
  if (!isNativeIOS()) return;

  (window as Window & { __liner_audio?: unknown }).__liner_audio =
    new NativeAudioElement();

  void LinerAudio.addListener("remotecommand", ({ command }) => {
    void import("@/features/player/engine/playerEngine").then(
      ({ playerEngine }) => {
        if (command === "next") void playerEngine.skipNext();
        else void playerEngine.skipPrevious();
      },
    );
  });
}
