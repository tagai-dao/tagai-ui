import Capacitor
import UIKit
import WebKit

final class TagAIBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NativeOAuthPlugin())
    }
}

@objc(NativeOAuthPlugin)
final class NativeOAuthPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "NativeOAuthPlugin"
    let jsName = "NativeOAuth"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "prepare", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise)
    ]

    private var authorizationDeadline: TimeInterval = 0
    private let authorizationHosts: Set<String> = ["accounts.google.com", "auth.privy.io", "privy.io"]

    @objc func prepare(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.authorizationDeadline = ProcessInfo.processInfo.systemUptime + 120
            call.resolve()
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.authorizationDeadline = 0
            call.resolve()
        }
    }

    override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard authorizationDeadline > ProcessInfo.processInfo.systemUptime,
              navigationAction.targetFrame?.isMainFrame == true,
              let url = navigationAction.request.url,
              url.scheme == "https",
              url.user == nil, url.password == nil,
              url.port == nil || url.port == 443,
              let host = url.host, authorizationHosts.contains(host)
        else { return nil }

        authorizationDeadline = 0
        UIApplication.shared.open(url) { [weak self] opened in
            if !opened { self?.notifyListeners("openFailed", data: [:]) }
        }
        return NSNumber(value: true)
    }
}
