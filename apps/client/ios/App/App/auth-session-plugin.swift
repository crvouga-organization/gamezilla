import AuthenticationServices
import Capacitor
import UIKit

private final class AuthPresentation: NSObject, ASWebAuthenticationPresentationContextProviding {
    let window: UIWindow

    init(_ window: UIWindow) {
        self.window = window
        super.init()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window
    }
}

@objc(AuthSessionPlugin)
public final class AuthSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AuthSessionPlugin"
    public let jsName = "AuthSession"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    private var session: ASWebAuthenticationSession?
    private var presentation: AuthPresentation?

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
              let api = Bundle.main.object(forInfoDictionaryKey: "MobileAPIHost") as? String,
              let scheme = Bundle.main.object(forInfoDictionaryKey: "MobileAuthScheme") as? String,
              let flow = AuthReturn(raw: raw, api: api, host: host, scheme: scheme, nonce: UUID()) else {
            call.reject("Unable to start sign-in.")
            return
        }
        guard let scene = bridge?.viewController?.view.window?.windowScene,
              scene.activationState == .foregroundActive,
              let window = scene.keyWindow else {
            call.reject("Sign-in needs an active window. Return to the app and try again.")
            return
        }
        let context = AuthPresentation(window)
        presentation = context
        let auth = ASWebAuthenticationSession(
            url: flow.launch, callbackURLScheme: scheme
        ) { callback, error in
            DispatchQueue.main.async {
                guard self.presentation === context else { return }
                self.session = nil
                self.presentation = nil
                if let callback, let response = flow.response(callback) {
                    call.resolve(["type": "success", "url": response])
                } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                    call.resolve(["type": "cancel"])
                } else if callback != nil {
                    call.reject("The sign-in link didn’t match this attempt. Start sign-in again.")
                } else if let error {
                    let code = (error as NSError).code
                    call.reject("iOS couldn’t complete sign-in (error \(code)). Close the app and try again.")
                } else {
                    call.reject("The browser closed without a sign-in link. Try again.")
                }
            }
        }
        session = auth
        auth.presentationContextProvider = context
        if !auth.start() {
            session = nil
            presentation = nil
            call.reject("Unable to present sign-in.")
        }
    }
}
