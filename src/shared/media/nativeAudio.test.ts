import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock the Capacitor plugin so the element can be driven without a native runtime.
type Cb = (payload?: unknown) => void;
const listeners = new Map<string, Cb>();
const calls: Record<string, unknown[]> = {};
function record(name: string) {
  return (...args: unknown[]) => {
    (calls[name] ??= []).push(args[0]);
    return Promise.resolve();
  };
}

vi.mock("./linerAudioPlugin", () => ({
  LinerAudio: {
    load: record("load"),
    play: record("play"),
    pause: record("pause"),
    stop: record("stop"),
    seek: record("seek"),
    setVolume: record("setVolume"),
    setRate: record("setRate"),
    setNowPlaying: record("setNowPlaying"),
    addListener: (event: string, cb: Cb) => {
      listeners.set(event, cb);
      return Promise.resolve({ remove: () => Promise.resolve() });
    },
  },
}));

import { NativeAudioElement } from "./nativeAudio";

async function flush() {
  // let wireNativeEvents() finish registering all addListener awaits
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

describe("NativeAudioElement bridge", () => {
  beforeEach(() => {
    listeners.clear();
    for (const k of Object.keys(calls)) delete calls[k];
  });

  it("sets src -> native load, and clears state", async () => {
    const el = new NativeAudioElement();
    await flush();
    el.src = "https://cdn/x.m4a";
    expect(calls.load?.[0]).toEqual({ url: "https://cdn/x.m4a" });
    expect(el.currentSrc).toBe("https://cdn/x.m4a");
    expect(el.paused).toBe(true);
    expect(el.readyState).toBe(0);
  });

  it("mirrors native events into state and fires DOM events", async () => {
    const el = new NativeAudioElement();
    await flush();
    const seen: string[] = [];
    for (const t of ["loadedmetadata", "canplay", "playing", "timeupdate", "ended"])
      el.addEventListener(t, () => seen.push(t));

    listeners.get("loadedmetadata")!({ duration: 210 });
    expect(el.duration).toBe(210);
    expect(el.readyState).toBeGreaterThanOrEqual(1);

    listeners.get("canplay")!();
    listeners.get("playing")!();
    expect(el.paused).toBe(false);
    expect(el.readyState).toBeGreaterThanOrEqual(3);

    listeners.get("timeupdate")!({ currentTime: 12.5, duration: 210 });
    expect(el.currentTime).toBe(12.5);

    listeners.get("ended")!();
    expect(el.ended).toBe(true);
    expect(el.paused).toBe(true);

    expect(seen).toEqual(["loadedmetadata", "canplay", "playing", "timeupdate", "ended"]);
  });

  it("play/pause/seek/volume/rate delegate to native", async () => {
    const el = new NativeAudioElement();
    await flush();
    void el.play();
    el.pause();
    el.currentTime = 30;
    el.volume = 0.5;
    el.playbackRate = 1.25;
    expect(calls.play?.length).toBe(1);
    expect(calls.pause?.length).toBe(1);
    expect(calls.seek?.[0]).toEqual({ time: 30 });
    expect(calls.setVolume?.[0]).toEqual({ volume: 0.5 });
    expect(calls.setRate?.[0]).toEqual({ rate: 1.25 });
  });

  it("supports { once: true } listeners (EventTarget semantics)", async () => {
    const el = new NativeAudioElement();
    await flush();
    let n = 0;
    el.addEventListener("canplay", () => n++, { once: true });
    listeners.get("canplay")!();
    listeners.get("canplay")!();
    expect(n).toBe(1);
  });
});
