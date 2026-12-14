import Capacitor
import SwiftUI

private struct SplashCoverView: View {
    var body: some View {
        ZStack {
            Color("SplashBackground")
            Image("Splash")
                .resizable()
                .scaledToFit()
                .frame(width: 96, height: 96)
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
}

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate
    @StateObject private var launchCoordinator = AppLaunchCoordinator()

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
