#if IOS_GUEST_LESSONS
import CoreGraphics
import Foundation
import XCTest

// Append both fixtures to the UI test source in the verification copy only.
// Use a dedicated fresh iPhone simulator and mobile assets aimed at unused
// loopback. Run only mobile-ui-tests/GuestLessonsTests/testOfflineGuestLessons.
enum GuestGame: String, CaseIterable {
    case numberlink = "numberlink"
    case sokoban = "sokoban"
    case chess = "chess"
    case connectFour = "connect-four"
    case battleship = "battleship"
    case quoridor = "quoridor"
    case wordTiles = "word-tiles"
    case hearts = "hearts"
    case pong = "pong"
    case lightCycles = "light-cycles"

    var title: String { rawValue.replacingOccurrences(of: "-", with: " ").capitalized }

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
final class GuestLessonJourney {
    private let app = XCUIApplication()
    private var web: XCUIElement { app.webViews.firstMatch }
    private var viewport: CGRect { web.frame.intersection(app.frame) }
    private var elements: XCUIElementQuery { web.descendants(matching: .any) }
    private var activeStep: String?
    private var lastTarget = "app launch"
    private var lastQuery: XCUIElementQuery?

    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    // Re-query after transitions. Only menus and Settings may scroll. A swipe on
    // a live board would itself be a move in several of these games.
    private func wait(
        _ query: XCUIElementQuery, for name: String, reading: Bool = false,
        scroll: Bool = false, timeout: TimeInterval = 12, fallback: XCUIElementQuery? = nil
    ) throws -> XCUIElement {
        lastTarget = name
        lastQuery = query
        let clock = ProcessInfo.processInfo
        let deadline = clock.systemUptime + timeout
        var nextSwipe = clock.systemUptime + 1
        var swipes = 0
        repeat {
            guard app.state == .runningForeground, web.exists else {
                throw Failure(description: "Lost the guest web view while waiting for \(name)")
            }
            let visible = viewport
            var above = false
            let candidates = query.allElementsBoundByIndex + (fallback?.allElementsBoundByIndex ?? [])
            for item in candidates where item.exists {
                let frame = item.frame
                guard !frame.isEmpty, !frame.isInfinite else { continue }
                above = frame.midY < visible.midY
                guard visible.contains(CGPoint(x: frame.midX, y: frame.midY)) else { continue }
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

    func point(_ target: XCUIElement, x: CGFloat, y: CGFloat) throws -> XCUICoordinate {
        guard target.exists, target.isEnabled, target.isHittable else {
            throw Failure(description: "Board gesture target became unavailable")
        }
        let contact = target.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
        guard viewport.contains(contact.screenPoint) else {
            throw Failure(description: "Board gesture would leave the visible web view")
        }
        return contact
    }

    private func button(_ label: String, exact: Bool = false, scroll: Bool = false) throws -> XCUIElement {
        let name = exact ? "label ==[c] %@" : "label BEGINSWITH[c] %@"
        let matches = web.buttons.matching(NSPredicate(format: name, label))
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
        try read("No spaces yet")
        try button("New space").tap()
        _ = try button("Back to spaces", exact: true)
    }

    private func howToPlayTile() throws -> XCUIElement {
        return try button("How to play", exact: true, scroll: true)
    }

    private func gameSelect() throws -> XCUIElement {
        let trigger = web.buttons.matching(NSPredicate(
            format: "label ==[c] 'Game' OR label BEGINSWITH[c] 'Game '"
        ))
        return try wait(trigger, for: "Game select", scroll: true)
    }

    private func chooseGame(_ game: GuestGame) throws {
        let trigger = try gameSelect()
        if trigger.label.range(of: game.title, options: .caseInsensitive) == nil {
            trigger.tap()
            try read("Choose a game")
            try control(game.title, exact: true, scroll: true).tap()
        }
    }

    private func roomBack() throws -> XCUIElement {
        // The space header names the fresh room after the host, who can have a
        // generated guest name. While the host is unknown the title is “Space”.
        let roomBackPattern = "^Back to (?:Space|.+[’']s space)$"
        let back = web.buttons.matching(NSPredicate(format: "label MATCHES %@", roomBackPattern))
        return try wait(back, for: "Back to the guest space")
    }

    private func openHowToPlay(_ game: GuestGame) throws {
        try howToPlayTile().tap()
        _ = try roomBack()
        try chooseGame(game)
    }

    func rejectSaveWarning() throws {
        let warning = elements.matching(NSPredicate(
            format: "label CONTAINS[c] 'Progress could not be saved' OR label CONTAINS[c] 'Retry saving progress'"
        ))
        if warning.firstMatch.exists {
            lastTarget = "save warning"
            lastQuery = warning
            throw Failure(description: "The lesson reported a progress save failure")
        }
    }

    private func syllabus(_ game: GuestGame, completed: Int) throws {
        let heading = elements.matching(NSPredicate(
            format: "label CONTAINS[c] 'How to play' AND label CONTAINS[c] %@",
            game.title
        ))
        _ = try wait(heading, for: "How to play \(game.title)", reading: true)
        let count = "\(completed) of [1-9][0-9]* lessons complete"
        let progress = elements.matching(NSPredicate(format: "label MATCHES[c] %@", count))
        _ = try wait(progress, for: count, reading: true, scroll: true)
        try rejectSaveWarning()
    }

    func open(_ game: GuestGame, in activity: XCTActivity) throws -> XCUIElement {
        try openHowToPlay(game)
        try syllabus(game, completed: 0)
        capture("\(game.rawValue)-menu", in: activity)
        try button("Start course", scroll: true).tap()
        try read(game.firstLesson.title)
        let target = try control(game.firstLesson.target)
        guard !web.buttons["Next lesson"].firstMatch.exists else {
            throw Failure(description: "Lesson already complete before guest input")
        }
        capture("\(game.rawValue)-first-lesson", in: activity)
        return target
    }

    private func allLessons() throws {
        let direct = web.buttons.matching(NSPredicate(format: "label == 'All lessons'"))
        let more = web.buttons.matching(NSPredicate(format: "label == 'More'"))
        let action = try wait(direct, for: "All lessons or More", fallback: more)
        try rejectSaveWarning()
        if action.label == "More" {
            action.tap()
            let list = try wait(direct, for: "All lessons in More")
            try rejectSaveWarning()
            list.tap()
        } else {
            action.tap()
        }
    }

    private func returnToLauncher() throws {
        try roomBack().tap()
        _ = try button("Back to spaces", exact: true)
        _ = try howToPlayTile()
    }

    func leave(_ game: GuestGame) throws {
        try allLessons()
        try syllabus(game, completed: 1)
        try returnToLauncher()
        // The initial completion is optimistic. Check it again after leaving the mode.
        try openHowToPlay(game)
        try syllabus(game, completed: 1)
        _ = try button("Continue:", scroll: true)
        try returnToLauncher()
    }

    func capture(_ name: String, in activity: XCTActivity) {
        let item = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        item.name = name
        item.lifetime = .keepAlways
        activity.add(item)
    }

    // Keep diagnostics scoped to the fixture's own locator. The full accessibility
    // tree can contain account data, room names and other unrelated screen text.
    func diagnoseFailure(_ reason: String = "XCTest interrupted the guest step") {
        guard let name = activeStep else { return }
        activeStep = nil
        XCTContext.runActivity(named: "\(name) failure") { activity in
            capture("\(name)-failure", in: activity)
            var notes = [reason, "Target \(lastTarget)", "App state \(app.state.rawValue)"]
            if app.state == .runningForeground, web.exists, let query = lastQuery {
                let found = query.allElementsBoundByIndex
                notes.append("Web view \(web.frame), matches \(found.count)")
                for item in found.prefix(5) where item.exists {
                    notes.append(
                        "Role \(item.elementType.rawValue), frame \(item.frame), " +
                        "enabled \(item.isEnabled), hittable \(item.isHittable)")
                }
            }
            let details = XCTAttachment(string: notes.joined(separator: "\n"))
            details.name = "\(name)-diagnostics"
            details.lifetime = .keepAlways
            activity.add(details)
        }
    }

    func step(_ name: String, _ body: (XCTActivity) throws -> Void) throws {
        activeStep = name
        do {
            try XCTContext.runActivity(named: name) { try body($0) }
            activeStep = nil
        } catch {
            diagnoseFailure((error as? Failure)?.description ?? "Guest action failed")
            throw Failure(description: "\(name): \(error)")
        }
    }
}

final class GuestLessonsTests: XCTestCase {
    @MainActor
    func testOfflineGuestLessons() throws {
        continueAfterFailure = false
        let journey = GuestLessonJourney()
        // Native XCUI action failures can interrupt the activity without throwing a Swift error.
        addTeardownBlock { await journey.diagnoseFailure() }
        try journey.step("offline-guest") { _ in try journey.start() }
        for game in GuestGame.allCases {
            try journey.step(game.rawValue) { activity in
                let target = try journey.open(game, in: activity)
                try journey.finish(game, from: target, in: activity)
                try journey.leave(game)
            }
        }
    }
}
#endif
