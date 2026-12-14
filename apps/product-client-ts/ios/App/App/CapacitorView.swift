import SwiftUI
import Capacitor

public final class ProductBridgeViewController: CAPBridgeViewController {
    public override func capacitorDidLoad() {
        if #available(iOS 17.4, *) {
            bridge?.registerPluginInstance(AuthSessionPlugin())
        }
        bridge?.registerPluginInstance(StoreBillingPlugin())
        bridge?.registerPluginInstance(NativeSqlitePlugin())
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        let controller = ProductBridgeViewController()
        controller.loadViewIfNeeded()
        controller.webView?.allowsBackForwardNavigationGestures = true
        return controller
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
