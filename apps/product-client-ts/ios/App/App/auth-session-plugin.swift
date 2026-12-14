import AuthenticationServices
import Capacitor
import UIKit

@available(iOS 17.4, *)
@objc(AuthSessionPlugin)
public final class AuthSessionPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    public let identifier = "AuthSessionPlugin"
    public let jsName = "AuthSession"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    private var session: ASWebAuthenticationSession?
    private var anchor: UIWindow?

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchor ?? ASPresentationAnchor()
    }

    @objc func open(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.start(call)
        }
    }

    private func start(_ call: CAPPluginCall) {
        guard session == nil else {
            call.resolve(["type": "locked"])
            return
        }
        guard let host = Bundle.main.object(forInfoDictionaryKey: "MobileWebHost") as? String,
              let raw = call.getString("url"),
              let url = URL(string: raw),
              url.scheme == "https", url.user == nil, url.password == nil,
              let api = Bundle.main.object(forInfoDictionaryKey: "MobileAPIHost") as? String,
              url.host == api, url.port == nil,
              url.path == "/api/auth/oauth/launch",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              items.filter({ $0.name == "callbackUrl" }).map({ $0.value }) == ["https://\(host)/sso-callback"],
              let window = bridge?.viewController?.view.window else {
            call.reject("Unable to start sign-in.")
            return
        }
        anchor = window
        let auth = ASWebAuthenticationSession(
            url: url, callback: .https(host: host, path: "/sso-callback")
        ) { callback, error in
            DispatchQueue.main.async {
                self.session = nil
                self.anchor = nil
                if let callback {
                    call.resolve(["type": "success", "url": callback.absoluteString])
                } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                    call.resolve(["type": "cancel"])
                } else {
                    call.reject("Sign-in could not return to the app.")
                }
            }
        }
        session = auth
        auth.presentationContextProvider = self
        if !auth.start() {
            session = nil
            anchor = nil
            call.reject("Unable to present sign-in.")
        }
    }
}
