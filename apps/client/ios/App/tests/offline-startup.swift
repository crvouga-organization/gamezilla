import XCTest

final class OfflineStartupTests: XCTestCase {
    @MainActor
    func testStartSpaceAndReopenWithUnreachableServer() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        let coldStart = ProcessInfo.processInfo.systemUptime
        app.launch()
        let coldLaunched = ProcessInfo.processInfo.systemUptime
        let create = app.webViews.buttons["New space"].firstMatch
        XCTAssertTrue(create.waitForExistence(timeout: 25), app.debugDescription)
        let coldTotal = ProcessInfo.processInfo.systemUptime - coldStart
        let coldAfterLaunch = ProcessInfo.processInfo.systemUptime - coldLaunched
        print("Seconds from cold launch to New space button: \(coldTotal)")
        print("Seconds from XCTest launch return to New space button: \(coldAfterLaunch)")
        XCTAssertLessThan(coldAfterLaunch, 20, app.debugDescription)
        let empty = app.webViews.staticTexts["No spaces yet"].firstMatch
        let saved = app.webViews.staticTexts["Hosting 1 space"].firstMatch
        let lobbyDeadline = ProcessInfo.processInfo.systemUptime + 10
        while !empty.exists && !saved.exists && ProcessInfo.processInfo.systemUptime < lobbyDeadline {
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.25))
        }
        if !saved.exists {
            XCTAssertTrue(empty.exists, app.debugDescription)
            let tab = app.webViews.descendants(matching: .any)["Notifications"].firstMatch
            XCTAssertTrue(tab.waitForExistence(timeout: 5), app.debugDescription)
            XCTAssertGreaterThan(app.frame.maxY - tab.frame.maxY, 20, "Tabs must clear the home indicator")
            create.tap()
            let detail = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Back'")).firstMatch
            XCTAssertTrue(detail.waitForExistence(timeout: 15), app.debugDescription)
            XCTAssertGreaterThan(detail.frame.minY, 20, "SpaceBar Back button must clear the iOS status bar safe area: \(app.debugDescription)")
            detail.tap()
            XCTAssertTrue(saved.waitForExistence(timeout: 15), app.debugDescription)
        }
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertTrue(saved.waitForExistence(timeout: 15), app.debugDescription)
        app.terminate()
        let warmStart = ProcessInfo.processInfo.systemUptime
        app.launch()
        let warmLaunched = ProcessInfo.processInfo.systemUptime
        XCTAssertTrue(saved.waitForExistence(timeout: 25), app.debugDescription)
        let warmTotal = ProcessInfo.processInfo.systemUptime - warmStart
        let warmAfterLaunch = ProcessInfo.processInfo.systemUptime - warmLaunched
        print("Seconds from warm relaunch to persisted lobby: \(warmTotal)")
        print("Seconds from warm XCTest launch return to persisted lobby: \(warmAfterLaunch)")
        XCTAssertLessThan(warmAfterLaunch, 20, app.debugDescription)
    }
}

final class GoogleSignInTests: XCTestCase {
    @MainActor
    func testGoogleAccountReturnsToNotifications() async throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let web = app.webViews
        let tab = web.buttons["Notifications"].firstMatch
        XCTAssertTrue(tab.waitForExistence(timeout: 30), app.debugDescription)
        tab.tap()
        let signIn = web.buttons["Sign in"].firstMatch
        XCTAssertTrue(signIn.waitForExistence(timeout: 15), app.debugDescription)
        signIn.tap()
        let google = web.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Google'")).firstMatch
        XCTAssertTrue(google.waitForExistence(timeout: 15), app.debugDescription)
        let endpoint = try XCTUnwrap(URL(string: "https://127.0.0.1:18443/google-target"))
        let viewport = web.firstMatch
        var point: [Double] = []
        for _ in 0..<20 {
            try await Task.sleep(nanoseconds: 250_000_000)
            let (data, _) = try await URLSession.shared.data(from: endpoint)
            let next = try JSONDecoder().decode([Double].self, from: data)
            if next.count == 2 && next == point { break }
            point = next
        }
        guard point.count == 2 else {
            XCTFail("Google button center is obscured or outside the viewport (point=\(point))")
            return
        }
        let center = CGVector(dx: point[0], dy: point[1])
        print("Google sign-in frame: \(google.frame), viewport: \(viewport.frame), rendered center: \(center)")
        viewport.coordinate(withNormalizedOffset: center).tap()

        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let prompt = NSPredicate(format: "label IN %@", ["Continue", "Allow", "Continue to Sign In"])
        let browser = XCUIApplication(bundleIdentifier: "com.apple.SafariViewService")
        let auth = XCUIApplication(bundleIdentifier: "com.apple.AuthenticationServicesUI")
        let owners = [springboard, app, auth, browser]
        let alice = NSPredicate(format: "label CONTAINS[c] 'Alice Tester' OR label CONTAINS[c] 'alice@gmail.com'")
        var accepted = false
        // The 35 s budget covers a late iOS prompt. After Continue the
        // emulator chooser still needs its own window: a loaded simulator
        // has taken ~14 s to expose Alice, which overruns a deadline that
        // started when Google was tapped.
        var deadline = ProcessInfo.processInfo.systemUptime + 35
        var chooser: XCUIApplication?
        func tapAlice(in owner: XCUIApplication, requireHittable: Bool) -> Bool {
            let account = owner.descendants(matching: .any).matching(alice).firstMatch
            guard account.exists && (!requireHittable || account.isHittable) else { return false }
            account.tap()
            chooser = owner
            return true
        }
        repeat {
            for owner in owners where owner == app || owner == springboard || owner.state == .runningForeground {
                if !accepted {
                    let accept = owner.buttons.matching(prompt).firstMatch
                    if accept.exists && accept.isHittable {
                        accept.tap()
                        accepted = true
                        deadline = max(
                            deadline,
                            ProcessInfo.processInfo.systemUptime + 25
                        )
                    }
                }
                if tapAlice(in: owner, requireHittable: true) { break }
            }
            if chooser == nil {
                if web.buttons["Try again"].firstMatch.exists {
                    XCTFail("Sign-in failed before account selection")
                    return
                }
                RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.5))
            }
        } while chooser == nil && ProcessInfo.processInfo.systemUptime < deadline
        if chooser == nil {
            for owner in owners where owner == app || owner == springboard || owner.state == .runningForeground {
                if tapAlice(in: owner, requireHittable: false) { break }
            }
        }
        guard let chooser else {
            XCTFail("Google emulator chooser missing. Accepted iOS prompt: \(accepted). Google button visible: \(google.exists). Signing in: \(web.staticTexts["Signing in…"].firstMatch.exists)")
            return
        }
        let consent = chooser.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Allow &'")).firstMatch
        XCTAssertTrue(consent.waitForExistence(timeout: 15), "Google emulator did not request consent")
        consent.tap()
        let inbox = web.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] 'all caught up'")).firstMatch
        XCTAssertTrue(inbox.waitForExistence(timeout: 30), app.debugDescription)
        XCTAssertFalse(signIn.exists)
    }
}

final class AuthReturnTests: XCTestCase {
    func testSignInReturnsOnlyToTheInitiatingSession() throws {
        let web = "https://www.example.test/sso-callback"
        let raw = "https://api.example.test/api/auth/oauth/launch?provider=google&callbackUrl=https%3A%2F%2Fwww.example.test%2Fsso-callback&linkTicket=abc%3D"
        let nonce = try XCTUnwrap(UUID(uuidString: "7633BDA9-7822-4303-8831-A81EEB9C53DE"))
        func start(_ url: String) -> AuthReturn? {
            AuthReturn(raw: url, api: "api.example.test", host: "www.example.test", scheme: "example", nonce: nonce)
        }
        let flow = try XCTUnwrap(start(raw))
        let items = try XCTUnwrap(URLComponents(url: flow.launch, resolvingAgainstBaseURL: false)?.queryItems)
        let callback = try XCTUnwrap(items.first(where: { $0.name == "callbackUrl" })?.value)
        XCTAssertEqual(callback, "example://sso-callback/" + nonce.uuidString)
        XCTAssertEqual(items.first(where: { $0.name == "linkTicket" })?.value, "abc=")
        for query in ["?code=one%2Btime", "?error=cancelled"] {
            XCTAssertEqual(flow.response(try XCTUnwrap(URL(string: callback + query))), web + query)
        }
        let normalized = "EXAMPLE://SSO-CALLBACK/" + nonce.uuidString + "?code=a%2Bb#"
        XCTAssertEqual(flow.response(try XCTUnwrap(URL(string: normalized))), web + "?code=a%2Bb")
        for url in [web, callback + "old?code=old", callback + "?code=x#other", callback,
                    "example://other/" + nonce.uuidString + "?code=wrong",
                    "example://user@sso-callback/" + nonce.uuidString + "?code=wrong",
                    "example://sso-callback:80/" + nonce.uuidString + "?code=wrong"] {
            XCTAssertNil(flow.response(try XCTUnwrap(URL(string: url))))
        }
        XCTAssertNil(start(raw + "&callbackUrl=other"))
        XCTAssertNil(start(raw.replacingOccurrences(of: "www.", with: "other.")))
        XCTAssertNil(start(raw.replacingOccurrences(of: "api.example", with: "other.example")))
    }
}
