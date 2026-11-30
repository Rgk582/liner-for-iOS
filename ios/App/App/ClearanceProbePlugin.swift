import Foundation
import Capacitor
import WebKit

// Path-1 probe: can an on-device WKWebView earn Cloudflare cf_clearance for api.tryliner.fun
// (the way the Electron desktop app does), so the native HTTP layer can then reach the music API?
// Loads the origin in a hidden WKWebView, waits for the managed challenge to resolve, then replays
// a request natively with that cf_clearance + the webview's exact UA and reports whether it got past
// the WAF. Self-contained so JS only has to show the result.
@objc(ClearanceProbePlugin)
public class ClearanceProbePlugin: CAPPlugin, CAPBridgedPlugin, WKNavigationDelegate {
    public let identifier = "ClearanceProbePlugin"
    public let jsName = "ClearanceProbe"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "earnClearance", returnType: CAPPluginReturnPromise)
    ]

    private var webView: WKWebView?
    private var pendingCall: CAPPluginCall?
    private var polls = 0
    private var finished = false
    private var probeUrl = "https://api.tryliner.fun/v1/charts/tracks"

    @objc func earnClearance(_ call: CAPPluginCall) {
        let origin = call.getString("origin") ?? "https://api.tryliner.fun/"
        probeUrl = call.getString("probe") ?? probeUrl
        guard let url = URL(string: origin) else { call.reject("bad url"); return }
        DispatchQueue.main.async {
            self.pendingCall = call
            self.polls = 0
            self.finished = false
            let wv = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1))
            wv.navigationDelegate = self
            wv.isHidden = true
            self.bridge?.viewController?.view.addSubview(wv)
            self.webView = wv
            wv.load(URLRequest(url: url))
            DispatchQueue.main.asyncAfter(deadline: .now() + 35) { self.collectAndProbe() }
        }
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        schedulePoll()
    }

    private func schedulePoll() {
        guard !finished else { return }
        polls += 1
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            guard !self.finished else { return }
            WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
                let hasCf = cookies.contains { $0.name == "cf_clearance" }
                if hasCf || self.polls >= 10 { self.collectAndProbe() }
                else { self.schedulePoll() }
            }
        }
    }

    // Copy cf_clearance (+ zone cookies) into the shared jar, grab the webview UA, then do a native
    // request to the music API and classify whether we're past Cloudflare.
    private func collectAndProbe() {
        guard !finished else { return }
        finished = true
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
            let clearance = cookies.first { $0.name == "cf_clearance" }?.value
            for c in cookies where c.domain.contains("tryliner") {
                HTTPCookieStorage.shared.setCookie(c)
            }
            self.webView?.evaluateJavaScript("navigator.userAgent") { ua, _ in
                let uaStr = (ua as? String) ?? ""
                self.nativeProbe(clearance: clearance, ua: uaStr) { status, kind, snippet in
                    DispatchQueue.main.async {
                        self.webView?.removeFromSuperview()
                        self.webView = nil
                        self.pendingCall?.resolve([
                            "clearanceEarned": clearance != nil,
                            "cookieNames": cookies.map { $0.name },
                            "probeStatus": status,
                            "pastWall": kind != "cf-block",
                            "kind": kind,
                            "snippet": snippet
                        ])
                        self.pendingCall = nil
                    }
                }
            }
        }
    }

    private func nativeProbe(clearance: String?, ua: String,
                             done: @escaping (Int, String, String) -> Void) {
        guard let url = URL(string: probeUrl) else { done(0, "bad-url", ""); return }
        var req = URLRequest(url: url)
        req.timeoutInterval = 20
        if !ua.isEmpty { req.setValue(ua, forHTTPHeaderField: "User-Agent") }
        req.setValue("https://api.tryliner.fun", forHTTPHeaderField: "Origin")
        if let cf = clearance { req.setValue("cf_clearance=\(cf)", forHTTPHeaderField: "Cookie") }
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let body = String(data: data ?? Data(), encoding: .utf8) ?? ""
            let low = body.lowercased()
            let kind: String
            if low.contains("been blocked") || low.contains("attention required") { kind = "cf-block" }
            else if body.hasPrefix("{") || body.hasPrefix("[") { kind = "json" }
            else { kind = "other" }
            done(status, kind, String(body.prefix(100)))
        }.resume()
    }
}
