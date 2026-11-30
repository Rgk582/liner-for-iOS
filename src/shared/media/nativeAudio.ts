import { LinerAudio } from "./linerAudioPlugin";

// A duck-typed stand-in for the single HTMLAudioElement that playerRuntime drives, backed by
// the native AVQueuePlayer. playerRuntime reads window.__liner_audio before creating its own
// <audio>, so installing one of these routes playback through native (background + lockscreen)
// with zero edits to the engine. Only the subset of the HTMLMediaElement surface the engine
// actually uses is implemented (enumerated from playerRuntime.ts); setSinkId is intentionally
// absent so the output-device code paths stay no-ops.
//
// NOTE (deferred contract): this is the basic bridge — single current item, JS-driven queue
// advance on `ended`. The suspension-safe retain/replay + occurrence-identity contracts
// (rev7 R4-02/R5-01/R5-02) are NOT yet implemented here; locked auto-advance past the current
// item is not guaranteed until the plugin gains an enqueue/replay API. Flagged, not faked.

type Ev =
  | "timeupdate"
  | "durationchange"
  | "loadedmetadata"
  | "canplay"
  | "playing"
  | "pause"
  | "waiting"
  | "ended"
  | "error";

const EMPTY_BUFFERED = {
  length: 0,
  start: () => 0,
  end: () => 0,
} as unknown as TimeRanges;

export class NativeAudioElement extends EventTarget {
  id = "liner-audio";
  crossOrigin: string | null = "anonymous";
  preload = "auto";
  defaultPlaybackRate = 1;
  preservesPitch = true;

  private _src = "";
  private _currentTime = 0;
  private _duration = NaN;
  private _paused = true;
  private _ended = false;
  private _volume = 1;
  private _rate = 1;
  private _readyState = 0; // HAVE_NOTHING
  private _networkState = 0; // NETWORK_EMPTY
  private _error: MediaError | null = null;

  constructor() {
    super();
    void this.wireNativeEvents();
  }

  private async wireNativeEvents(): Promise<void> {
    await LinerAudio.addListener("timeupdate", ({ currentTime, duration }) => {
      this._currentTime = currentTime;
      if (Number.isFinite(duration) && duration > 0) this._duration = duration;
      this.emit("timeupdate");
    });
    await LinerAudio.addListener("durationchange", ({ duration }) => {
      this._duration = duration;
      this.emit("durationchange");
    });
    await LinerAudio.addListener("loadedmetadata", ({ duration }) => {
      if (Number.isFinite(duration) && duration > 0) this._duration = duration;
      this._readyState = Math.max(this._readyState, 1); // HAVE_METADATA
      this.emit("loadedmetadata");
    });
    await LinerAudio.addListener("canplay", () => {
      this._readyState = Math.max(this._readyState, 3); // HAVE_FUTURE_DATA
      this._networkState = 1; // IDLE
      this.emit("canplay");
    });
    await LinerAudio.addListener("playing", () => {
      this._paused = false;
      this._ended = false;
      this._readyState = Math.max(this._readyState, 3);
      this.emit("playing");
    });
    await LinerAudio.addListener("pause", () => {
      this._paused = true;
      this.emit("pause");
    });
    await LinerAudio.addListener("waiting", () => {
      this._networkState = 2; // LOADING
      this.emit("waiting");
    });
    await LinerAudio.addListener("ended", () => {
      this._paused = true;
      this._ended = true;
      this.emit("ended");
    });
    await LinerAudio.addListener("error", ({ message }) => {
      this._error = { code: 4, message } as unknown as MediaError;
      this.emit("error");
    });
  }

  private emit(type: Ev): void {
    this.dispatchEvent(new Event(type));
  }

  // --- properties playerRuntime reads/writes ---
  get src(): string {
    return this._src;
  }
  set src(value: string) {
    this._src = value;
    this._ended = false;
    this._error = null;
    this._currentTime = 0;
    this._duration = NaN;
    this._readyState = 0;
    this._networkState = value ? 2 : 0;
    if (value) void LinerAudio.load({ url: value });
    else void LinerAudio.stop();
  }
  get currentSrc(): string {
    return this._src;
  }

  get currentTime(): number {
    return this._currentTime;
  }
  set currentTime(value: number) {
    this._currentTime = value;
    void LinerAudio.seek({ time: value });
  }

  get duration(): number {
    return this._duration;
  }
  get paused(): boolean {
    return this._paused;
  }
  get ended(): boolean {
    return this._ended;
  }
  get readyState(): number {
    return this._readyState;
  }
  get networkState(): number {
    return this._networkState;
  }
  get error(): MediaError | null {
    return this._error;
  }
  get buffered(): TimeRanges {
    return EMPTY_BUFFERED;
  }

  get volume(): number {
    return this._volume;
  }
  set volume(value: number) {
    this._volume = value;
    void LinerAudio.setVolume({ volume: value });
  }

  get playbackRate(): number {
    return this._rate;
  }
  set playbackRate(value: number) {
    this._rate = value;
    void LinerAudio.setRate({ rate: value });
  }

  // --- methods ---
  play(): Promise<void> {
    this._paused = false;
    return LinerAudio.play();
  }
  pause(): void {
    this._paused = true;
    void LinerAudio.pause();
  }
  load(): void {
    if (this._src) {
      this._readyState = 0;
      this._networkState = 2;
      void LinerAudio.load({ url: this._src });
    }
  }
  removeAttribute(name: string): void {
    if (name === "src") {
      this._src = "";
      void LinerAudio.stop();
    }
  }
}
