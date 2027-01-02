import Capacitor
import Foundation
import UIKit

@objc(LaunchIconPlugin)
public final class LaunchIconPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LaunchIconPlugin"
    public let jsName = "LaunchIcon"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
    ]

    // Only pre-bundled alternate icon sets can be selected. New artwork
    // requires a native build; choosing among these does not.
    private static let alternateNames: [String: String?] = [
        "violet": nil,
        "ink": "AppIcon-ink",
        "paper": "AppIcon-paper",
    ]

    @objc func set(_ call: CAPPluginCall) {
        guard let variant = call.getString("variant"),
            let name = Self.alternateNames[variant]
        else {
            call.reject("Unknown launch icon variant")
            return
        }
        guard UIApplication.shared.supportsAlternateIcons else {
            call.reject("Alternate icons are not supported on this device")
            return
        }
        UIApplication.shared.setAlternateIconName(name) { error in
            if let error {
                call.reject(error.localizedDescription)
            } else {
                call.resolve()
            }
        }
    }
}
