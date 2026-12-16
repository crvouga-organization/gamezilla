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
            ThemeChoice.shared.save(preference)
            self.bridge?.viewController?.view.backgroundColor = uiColor
            self.bridge?.webView?.backgroundColor = uiColor
            self.bridge?.webView?.scrollView.backgroundColor = uiColor
            if let window = self.bridge?.viewController?.view.window {
                window.backgroundColor = uiColor
                window.overrideUserInterfaceStyle = ThemeChoice.shared.interfaceStyle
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

private func resizedImage(_ image: UIImage, maxWidth: CGFloat) -> UIImage {
    let pixelWidth = image.size.width * image.scale
    guard maxWidth > 0, pixelWidth > maxWidth else { return image }
    let ratio = maxWidth / pixelWidth
    let targetSize = CGSize(
        width: floor(pixelWidth * ratio),
        height: max(1, floor(image.size.height * image.scale * ratio))
    )
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    return UIGraphicsImageRenderer(size: targetSize, format: format).image { _ in
        image.draw(in: CGRect(origin: .zero, size: targetSize))
    }
}

@objc(FeedbackCapturePlugin)
public final class FeedbackCapturePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FeedbackCapturePlugin"
    public let jsName = "FeedbackCapture"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "captureScreen", returnType: CAPPluginReturnPromise),
    ]

    @objc func captureScreen(_ call: CAPPluginCall) {
        let maxWidth = CGFloat(call.getDouble("maxWidth") ?? 1280)
        let quality = CGFloat(call.getDouble("quality") ?? 0.82)
        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else {
                call.reject("WebView unavailable")
                return
            }
            let configuration = WKSnapshotConfiguration()
            configuration.afterScreenUpdates = false
            webView.takeSnapshot(with: configuration) { image, error in
                if let error {
                    call.reject("Snapshot failed: \(error.localizedDescription)")
                    return
                }
                guard let image else {
                    call.reject("Snapshot returned empty image")
                    return
                }
                DispatchQueue.global(qos: .userInitiated).async {
                    let scaled = resizedImage(image, maxWidth: maxWidth)
                    guard let data = scaled.jpegData(compressionQuality: min(max(quality, 0.3), 0.95)) else {
                        call.reject("JPEG encoding failed")
                        return
                    }
                    call.resolve([
                        "base64": data.base64EncodedString(),
                        "contentType": "image/jpeg",
                        "width": Int(scaled.size.width * scaled.scale),
                        "height": Int(scaled.size.height * scaled.scale),
                    ])
                }
            }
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
        bridge?.registerPluginInstance(FeedbackCapturePlugin())
        bridge?.registerPluginInstance(systemChromePlugin)
        configureWebView()
    }

    private func splashBackgroundColor() -> UIColor {
        launchCanvasColor(for: traitCollection.userInterfaceStyle)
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
