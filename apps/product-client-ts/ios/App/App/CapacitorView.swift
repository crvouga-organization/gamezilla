import Capacitor
import Combine
import SwiftUI
import UIKit
import WebKit

@MainActor
public final class AppLaunchCoordinator: ObservableObject {
    @Published public private(set) var revealed = false

    public init() {}

    public func reveal() {
        guard !revealed else { return }
        revealed = true
    }
}

private func colorFromHex(_ hex: String) -> UIColor? {
    let clean = hex
        .trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(of: "#", with: "")
    guard clean.count == 6 || clean.count == 8, let value = UInt64(clean, radix: 16) else {
        return nil
    }
    if clean.count == 6 {
        let r = CGFloat((value >> 16) & 0xFF) / 255.0
        let g = CGFloat((value >> 8) & 0xFF) / 255.0
        let b = CGFloat(value & 0xFF) / 255.0
        return UIColor(red: r, green: g, blue: b, alpha: 1.0)
    }
    let r = CGFloat((value >> 24) & 0xFF) / 255.0
    let g = CGFloat((value >> 16) & 0xFF) / 255.0
    let b = CGFloat((value >> 8) & 0xFF) / 255.0
    let a = CGFloat(value & 0xFF) / 255.0
    return UIColor(red: r, green: g, blue: b, alpha: a)
}

@objc(SystemChromePlugin)
public final class SystemChromePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SystemChromePlugin"
    public let jsName = "SystemChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setBackgroundColor", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "revealApp", returnType: CAPPluginReturnPromise),
    ]

    weak var coordinator: AppLaunchCoordinator?

    @objc func setBackgroundColor(_ call: CAPPluginCall) {
        guard let hex = call.getString("color"), let uiColor = colorFromHex(hex) else {
            call.reject("Invalid color value")
            return
        }
        let preference = call.getString("preference")
        DispatchQueue.main.async {
            self.bridge?.viewController?.view.backgroundColor = uiColor
            self.bridge?.webView?.backgroundColor = uiColor
            self.bridge?.webView?.scrollView.backgroundColor = uiColor
            if let window = self.bridge?.viewController?.view.window {
                window.backgroundColor = uiColor
                if preference == "light" {
                    window.overrideUserInterfaceStyle = .light
                } else if preference == "dark" {
                    window.overrideUserInterfaceStyle = .dark
                } else if preference == "system" {
                    window.overrideUserInterfaceStyle = .unspecified
                }
            }
            call.resolve()
        }
    }

    @objc func revealApp(_ call: CAPPluginCall) {
        Task { @MainActor in
            self.coordinator?.reveal()
            call.resolve()
        }
    }
}

public final class ProductBridgeViewController: CAPBridgeViewController {
    private let systemChromePlugin = SystemChromePlugin()

    public var launchCoordinator: AppLaunchCoordinator? {
        didSet {
            systemChromePlugin.coordinator = launchCoordinator
        }
    }

    public override func viewDidLoad() {
        super.viewDidLoad()
        applySplashBackground()
    }

    public override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AuthSessionPlugin())
        bridge?.registerPluginInstance(StoreBillingPlugin())
        bridge?.registerPluginInstance(NativeSqlitePlugin())
        bridge?.registerPluginInstance(systemChromePlugin)
        configureWebView()
    }

    private func splashBackgroundColor() -> UIColor {
        UIColor(named: "SplashBackground") ?? UIColor(red: 0.106, green: 0.102, blue: 0.122, alpha: 1.0)
    }

    private func applySplashBackground() {
        let color = splashBackgroundColor()
        view.backgroundColor = color
        webView?.backgroundColor = color
        webView?.scrollView.backgroundColor = color
    }

    private func configureWebView() {
        applySplashBackground()
        guard let webView else { return }
        webView.allowsBackForwardNavigationGestures = false
        webView.isOpaque = false
        webView.scrollView.bounces = false
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.alwaysBounceHorizontal = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public var launchCoordinator: AppLaunchCoordinator?

    public init(launchCoordinator: AppLaunchCoordinator? = nil) {
        self.launchCoordinator = launchCoordinator
    }

    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        let controller = ProductBridgeViewController()
        controller.launchCoordinator = launchCoordinator
        return controller
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {
        if let bridgeController = vc as? ProductBridgeViewController {
            bridgeController.launchCoordinator = launchCoordinator
        }
    }
}
