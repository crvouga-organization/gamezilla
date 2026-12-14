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
        XCTAssertTrue(empty.waitForExistence(timeout: 10), app.debugDescription)
        let tab = app.webViews.descendants(matching: .any)["Notifications"].firstMatch
        XCTAssertTrue(tab.waitForExistence(timeout: 5), app.debugDescription)
        XCTAssertGreaterThan(app.frame.maxY - tab.frame.maxY, 20, "Tabs must clear the home indicator")
        create.tap()
        let detail = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Back'")).firstMatch
        XCTAssertTrue(detail.waitForExistence(timeout: 15), app.debugDescription)
        XCTAssertGreaterThan(detail.frame.minY, 20, "SpaceBar Back button must clear the iOS status bar safe area: \(app.debugDescription)")
        detail.tap()
        let saved = app.webViews.staticTexts["Hosting 1 space"].firstMatch
        XCTAssertTrue(saved.waitForExistence(timeout: 15), app.debugDescription)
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
