#if targetEnvironment(simulator) && IOS_GUEST_LESSONS
import XCTest

// Use a fresh iPhone simulator with the mobile assets and native API pointed at
// the unused loopback endpoint, before any sign-in fixtures. Build the mobile
// scheme with SWIFT_ACTIVE_COMPILATION_CONDITIONS='$(inherited) IOS_GUEST_LESSONS'
// and run -only-testing:mobile-ui-tests/GuestLessonsTests.
enum GuestGame: String, CaseIterable {
    // The launcher puts solo puzzles first when there is one person in the room.
    case numberlink = "Numberlink"
    case sokoban = "Sokoban"
    case chess = "Chess"
    case connectFour = "Connect Four"
    case battleship = "Battleship"
    case quoridor = "Quoridor"
    case wordTiles = "Word Tiles"
    case hearts = "Hearts"
    case pong = "Pong"
    case lightCycles = "Light Cycles"

    var firstLesson: (title: String, target: String) {
        switch self {
        case .numberlink: return ("Join matching numbers", "A1: endpoint 1, unfinished")
        case .sokoban: return ("Line up the push", "Sokoban board")
        case .chess: return ("Advance a pawn", "e2, White pawn")
        case .connectFour: return ("Drop a disc", "column 4, 0 of 6 occupied")
        case .battleship: return ("Place your fleet", "A9: open water")
        case .quoridor: return ("Advance your pawn", "e2: Empty, legal move")
        case .wordTiles: return ("Cross the centre star", "C, 3 points")
        case .hearts: return ("Lead the trick", "2 clubs, Two of clubs")
        case .pong: return ("Return a high ball", "Pong court")
        case .lightCycles: return ("Leave a trail", "Light Cycles arena")
        }
    }
}

@MainActor
struct GuestLessonJourney {
    private let app = XCUIApplication()
    private var web: XCUIElement { app.webViews.firstMatch }
    private var elements: XCUIElementQuery { web.descendants(matching: .any) }

    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    // Re-query after transitions. Only menus and Settings may scroll. A swipe on
    // a live board would itself be a move in several of these games.
    private func wait(
        _ query: XCUIElementQuery, for name: String, reading: Bool = false,
        scroll: Bool = false, timeout: TimeInterval = 12
    ) throws -> XCUIElement {
        let clock = ProcessInfo.processInfo
        let deadline = clock.systemUptime + timeout
        var nextSwipe = clock.systemUptime + 1
        var swipes = 0
        repeat {
            guard app.state == .runningForeground, web.exists else {
                throw Failure(description: "Lost the guest web view while waiting for \(name)")
            }
            let viewport = web.frame
            var above = false
            for item in query.allElementsBoundByIndex where item.exists {
                let frame = item.frame
                guard !frame.isEmpty else { continue }
                above = frame.midY < viewport.midY
                guard viewport.intersects(frame) else { continue }
                if reading || (item.isEnabled && item.isHittable) { return item }
            }
            if scroll && swipes < 4 && clock.systemUptime >= nextSwipe {
                if above {
                    web.swipeDown(velocity: .slow)
                } else {
                    web.swipeUp(velocity: .slow)
                }
                swipes += 1
                nextSwipe = clock.systemUptime + 1
            } else {
                RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.2))
            }
        } while clock.systemUptime < deadline
        throw Failure(description: "Timed out waiting for \(name)")
    }

    func read(_ text: String, timeout: TimeInterval = 12) throws {
        let matches = elements.matching(NSPredicate(format: "label CONTAINS[c] %@", text))
        _ = try wait(matches, for: text, reading: true, timeout: timeout)
    }

    func control(_ text: String, exact: Bool = false, scroll: Bool = false) throws -> XCUIElement {
        // WebKit can expose a menu item, switch, grid cell or arena with a
        // different role. Never tap the same words in a caption or prompt.
        let name = exact ? "label ==[c] %@" : "label CONTAINS[c] %@"
        let matches = elements.matching(NSPredicate(
            format: "\(name) AND elementType != %@", text,
            NSNumber(value: XCUIElement.ElementType.staticText.rawValue)
        ))
        return try wait(matches, for: text, scroll: scroll)
    }

    private func button(_ label: String, scroll: Bool = false) throws -> XCUIElement {
        let matches = web.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] %@", label))
        return try wait(matches, for: label, scroll: scroll)
    }

    func start() throws {
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        guard app.wait(for: .runningForeground, timeout: 25), web.waitForExistence(timeout: 25) else {
            throw Failure(description: "Guest web view did not open")
        }
        try read("No spaces yet", timeout: 25)
        try button("Account menu").tap()
        try read("Guest on this device")
        try control("Settings", exact: true).tap()
        let offline = try control("Work offline", exact: true, scroll: true)
        try read("Pause sync and multiplayer on this device")
        offline.tap()
        try read("Sync and multiplayer are paused")
        try button("Back").tap()
        try button("New space").tap()
        _ = try button("Back to spaces")
    }

    private func tile(_ game: GuestGame) throws -> XCUIElement {
        // The "Play now" shortcuts share the game name, but have no seat count.
        let tile = web.buttons.matching(NSPredicate(
            format: "label BEGINSWITH[c] %@ AND (label CONTAINS '1 player +' OR label ENDSWITH 'Solo')",
            game.rawValue
        ))
        return try wait(tile, for: "\(game.rawValue) tile", scroll: true)
    }

    func open(_ game: GuestGame, in activity: XCTActivity) throws -> XCUIElement {
        try tile(game).tap()
        let course = try button("How to play", scroll: true)
        capture("\(game.rawValue)-menu", in: activity)
        course.tap()
        try read("How to play \(game.rawValue)")
        try button("Start course", scroll: true).tap()
        let target = try control(game.firstLesson.target)
        try read(game.firstLesson.title)
        guard !web.buttons["Next lesson"].firstMatch.exists else {
            throw Failure(description: "Lesson already complete before guest input")
        }
        capture("\(game.rawValue)-first-lesson", in: activity)
        return target
    }

    func leave(_ game: GuestGame) throws {
        try button("All lessons").tap()
        try read("How to play \(game.rawValue)")
        // The space bar can name the room or mode in its Back label.
        try button("Back to ").tap()
        _ = try button("How to play", scroll: true)
        try button("Back to ").tap()
        _ = try button("Back to spaces")
        _ = try tile(game)
    }

    func capture(_ name: String, in activity: XCTActivity) {
        let item = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        item.name = name
        item.lifetime = .keepAlways
        activity.add(item)
    }

    func step(_ name: String, _ body: (XCTActivity) throws -> Void) throws {
        try XCTContext.runActivity(named: name) { activity in
            do {
                try body(activity)
            } catch {
                capture("\(name)-failure", in: activity)
                throw Failure(description: "\(name): \(error)")
            }
        }
    }
}

final class GuestLessonsTests: XCTestCase {
    @MainActor
    func testOfflineGuestLessons() throws {
        continueAfterFailure = false
        let journey = GuestLessonJourney()
        try journey.step("Offline guest") { _ in try journey.start() }
        for game in GuestGame.allCases {
            try journey.step(game.rawValue) { activity in
                _ = try journey.open(game, in: activity)
                try journey.leave(game)
            }
        }
    }
}
#endif
