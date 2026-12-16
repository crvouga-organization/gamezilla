import Capacitor
import SwiftUI
import UIKit

final class ThemeChoice: ObservableObject {
    static let shared = ThemeChoice()
    private static let storageKey = "ui.theme/preference"

    @Published private(set) var preference: String

    private init() {
        preference = UserDefaults.standard.string(forKey: Self.storageKey) ?? "system"
    }

    var colorScheme: ColorScheme? {
        switch preference {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    var interfaceStyle: UIUserInterfaceStyle {
        switch preference {
        case "light": return .light
        case "dark": return .dark
        default: return .unspecified
        }
    }

    func save(_ next: String?) {
        let value = next == "light" || next == "dark" ? next ?? "system" : "system"
        guard value != preference else { return }
        preference = value
        UserDefaults.standard.set(value, forKey: Self.storageKey)
    }
}

func launchCanvasColor(for style: UIUserInterfaceStyle) -> UIColor {
    if let named = UIColor(named: "LaunchCanvas") {
        return named
    }
    if style == .light {
        return UIColor(red: 0.9412, green: 0.9373, blue: 0.9529, alpha: 1)
    }
    return UIColor(red: 0.1059, green: 0.102, blue: 0.1216, alpha: 1)
}

private struct SplashCoverView: View {
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ZStack {
            canvas
            Image("Splash")
                .resizable()
                .scaledToFit()
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }

    private var canvas: Color {
        if UIColor(named: "LaunchCanvas") != nil {
            return Color("LaunchCanvas")
        }
        return Color(uiColor: launchCanvasColor(for: colorScheme == .light ? .light : .dark))
    }
}

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    @StateObject private var launchCoordinator = AppLaunchCoordinator()
    @StateObject private var theme = ThemeChoice.shared

    var body: some Scene {
        WindowGroup {
            ZStack {
                CapacitorView(launchCoordinator: launchCoordinator)
                    .ignoresSafeArea(.container, edges: .all)
                if !launchCoordinator.revealed {
                    SplashCoverView()
                        .transition(.opacity)
                        .allowsHitTesting(false)
                        .zIndex(1)
                }
            }
            .preferredColorScheme(theme.colorScheme)
            .animation(.easeOut(duration: 0.18), value: launchCoordinator.revealed)
            .task {
                try? await Task.sleep(for: .seconds(8))
                launchCoordinator.reveal()
            }
            .onOpenURL { url in
                SceneDelegateProxy.shared.handle(openURL: url)
            }
            .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                SceneDelegateProxy.shared.handle(userActivity: activity)
            }
        }
    }
}
