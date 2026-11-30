import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";

// Bridge to the native AVQueuePlayer (ios/App/App/LinerAudio). Playback runs natively so it
// survives backgrounding/lock; the webview only controls it and mirrors its state.
export interface NowPlayingInfo {
  title?: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  duration?: number;
}

export interface LinerAudioPlugin {
  load(options: { url: string }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  stop(): Promise<void>;
  seek(options: { time: number }): Promise<void>;
  setVolume(options: { volume: number }): Promise<void>;
  setRate(options: { rate: number }): Promise<void>;
  setNowPlaying(options: NowPlayingInfo): Promise<void>;

  // Native -> JS events.
  addListener(
    event: "timeupdate",
    cb: (d: { currentTime: number; duration: number }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: "durationchange" | "loadedmetadata",
    cb: (d: { duration: number }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: "canplay" | "playing" | "pause" | "waiting" | "ended",
    cb: () => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    event: "error",
    cb: (d: { message: string }) => void,
  ): Promise<PluginListenerHandle>;
  // Remote command (lockscreen/headset) asking JS to change track.
  addListener(
    event: "remotecommand",
    cb: (d: { command: "next" | "previous" }) => void,
  ): Promise<PluginListenerHandle>;
}

export const LinerAudio = registerPlugin<LinerAudioPlugin>("LinerAudio");
