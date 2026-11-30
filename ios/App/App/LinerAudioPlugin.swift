import Foundation
import Capacitor
import AVFoundation
import MediaPlayer

// Native playback for Liner iOS. Audio runs through AVPlayer under an AVAudioSession(.playback)
// so it keeps playing when the app is backgrounded/locked, with lockscreen controls via
// MPNowPlayingInfoCenter / MPRemoteCommandCenter. The webview (NativeAudioElement) controls it
// and mirrors state from the events emitted here.
//
// Basic bridge: single current item, JS advances the queue on `ended`. The suspension-safe
// enqueue/retain/replay contract (rev7) is a later addition.
@objc(LinerAudioPlugin)
public class LinerAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LinerAudioPlugin"
    public let jsName = "LinerAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setRate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setNowPlaying", returnType: CAPPluginReturnPromise)
    ]

    private var player: AVPlayer?
    private var item: AVPlayerItem?
    private var timeObserver: Any?
    private var statusObs: NSKeyValueObservation?
    private var tcsObs: NSKeyValueObservation?
    private var nowPlaying: [String: Any] = [:]

    override public func load() {
        configureSession()
        configureRemoteCommands()
    }

    private func configureSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
        try? session.setActive(true)
    }

    // MARK: - JS methods

    @objc func load(_ call: CAPPluginCall) {
        guard let urlString = call.getString("url"), let url = URL(string: urlString) else {
            call.reject("missing or invalid url")
            return
        }
        DispatchQueue.main.async {
            self.teardownItem()
            let newItem = AVPlayerItem(url: url)
            self.item = newItem
            if self.player == nil {
                self.player = AVPlayer(playerItem: newItem)
            } else {
                self.player?.replaceCurrentItem(with: newItem)
            }
            self.observe(newItem)
            self.addTimeObserver()
            call.resolve()
        }
    }

    @objc func play(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.configureSession()
            self.player?.play()
            call.resolve()
        }
    }

    @objc func pause(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.player?.pause()
            call.resolve()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.player?.pause()
            self.teardownItem()
            self.player?.replaceCurrentItem(with: nil)
            call.resolve()
        }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let seconds = call.getDouble("time") ?? 0
        DispatchQueue.main.async {
            self.player?.seek(to: CMTime(seconds: seconds, preferredTimescale: 1000))
            call.resolve()
        }
    }

    @objc func setVolume(_ call: CAPPluginCall) {
        let volume = Float(call.getDouble("volume") ?? 1.0)
        DispatchQueue.main.async {
            self.player?.volume = volume
            call.resolve()
        }
    }

    @objc func setRate(_ call: CAPPluginCall) {
        let rate = Float(call.getDouble("rate") ?? 1.0)
        DispatchQueue.main.async {
            if self.player?.timeControlStatus == .playing { self.player?.rate = rate }
            call.resolve()
        }
    }

    @objc func setNowPlaying(_ call: CAPPluginCall) {
        var info: [String: Any] = [:]
        if let title = call.getString("title") { info[MPMediaItemPropertyTitle] = title }
        if let artist = call.getString("artist") { info[MPMediaItemPropertyArtist] = artist }
        if let album = call.getString("album") { info[MPMediaItemPropertyAlbumTitle] = album }
        if let duration = call.getDouble("duration") {
            info[MPMediaItemPropertyPlaybackDuration] = duration
        }
        self.nowPlaying = info
        self.updateNowPlaying()
        call.resolve()
    }

    // MARK: - Observation

    private func observe(_ item: AVPlayerItem) {
        statusObs = item.observe(\.status, options: [.new]) { [weak self] item, _ in
            guard let self = self else { return }
            switch item.status {
            case .readyToPlay:
                let dur = item.duration.seconds
                let safe = (dur.isFinite && dur > 0) ? dur : 0
                self.notifyListeners("loadedmetadata", data: ["duration": safe])
                self.notifyListeners("canplay", data: [:])
            case .failed:
                self.notifyListeners("error", data: ["message": item.error?.localizedDescription ?? "playback failed"])
            default:
                break
            }
        }

        tcsObs = player?.observe(\.timeControlStatus, options: [.new]) { [weak self] player, _ in
            guard let self = self else { return }
            switch player.timeControlStatus {
            case .playing:
                self.notifyListeners("playing", data: [:])
                self.updateNowPlaying()
            case .paused:
                self.notifyListeners("pause", data: [:])
                self.updateNowPlaying()
            case .waitingToPlayAtSpecifiedRate:
                self.notifyListeners("waiting", data: [:])
            @unknown default:
                break
            }
        }

        NotificationCenter.default.addObserver(
            self, selector: #selector(didEnd(_:)),
            name: .AVPlayerItemDidPlayToEndTime, object: item)
    }

    @objc private func didEnd(_ note: Notification) {
        notifyListeners("ended", data: [:])
    }

    private func addTimeObserver() {
        guard let player = player, timeObserver == nil else { return }
        let interval = CMTime(seconds: 0.5, preferredTimescale: 1000)
        timeObserver = player.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            guard let self = self, let item = self.item else { return }
            let dur = item.duration.seconds
            self.notifyListeners("timeupdate", data: [
                "currentTime": time.seconds.isFinite ? time.seconds : 0,
                "duration": (dur.isFinite && dur > 0) ? dur : 0
            ])
            self.updateNowPlaying(currentTime: time.seconds)
        }
    }

    private func teardownItem() {
        statusObs?.invalidate(); statusObs = nil
        if let item = item {
            NotificationCenter.default.removeObserver(self, name: .AVPlayerItemDidPlayToEndTime, object: item)
        }
        item = nil
    }

    // MARK: - Lockscreen

    private func configureRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.addTarget { [weak self] _ in self?.player?.play(); return .success }
        center.pauseCommand.addTarget { [weak self] _ in self?.player?.pause(); return .success }
        center.nextTrackCommand.addTarget { [weak self] _ in
            self?.notifyListeners("remotecommand", data: ["command": "next"]); return .success
        }
        center.previousTrackCommand.addTarget { [weak self] _ in
            self?.notifyListeners("remotecommand", data: ["command": "previous"]); return .success
        }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let e = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self?.player?.seek(to: CMTime(seconds: e.positionTime, preferredTimescale: 1000))
            return .success
        }
    }

    private func updateNowPlaying(currentTime: Double? = nil) {
        var info = nowPlaying
        if let t = currentTime, t.isFinite { info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = t }
        info[MPNowPlayingInfoPropertyPlaybackRate] = (player?.timeControlStatus == .playing) ? 1.0 : 0.0
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }
}
