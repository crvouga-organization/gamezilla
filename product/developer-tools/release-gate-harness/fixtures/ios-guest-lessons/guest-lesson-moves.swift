#if IOS_GUEST_LESSONS
import XCTest

extension GuestLessonJourney {
    func finish(_ game: GuestGame, from target: XCUIElement, in activity: XCTActivity) throws {
        let success = try play(game, from: target)
        try rejectSaveWarning()
        try read(success)
        _ = try control("Next lesson", exact: true)
        try rejectSaveWarning()
        capture("\(game.rawValue)-lesson-complete", in: activity)
    }

    private func play(_ game: GuestGame, from target: XCUIElement) throws -> String {
        switch game {
        case .numberlink:
            let end = try control("C1: endpoint 1, unfinished")
            let start = try point(target, x: 0.5, y: 0.5)
            let finish = try point(end, x: 0.5, y: 0.5)
            start.press(forDuration: 0.12, thenDragTo: finish)
            return "The 1s are connected."
        case .sokoban:
            // The first room is six columns wide. Step right from the worker in column two.
            let worker = try point(target, x: 1.5 / 6, y: 0.5)
            let floor = try point(target, x: 2.5 / 6, y: 0.5)
            worker.press(forDuration: 0.12, thenDragTo: floor)
            return "You are beside the crate"
        case .chess:
            target.tap()
            try control("e4, empty, Legal destination").tap()
            return "You made your first move!"
        case .connectFour:
            let needsConfirmation = target.label.hasPrefix("Choose column 4")
            target.tap()
            if needsConfirmation {
                try control("Drop in column 4 to confirm, 0 of 6 occupied").tap()
            }
            return "The disc fell to the lowest empty space"
        case .battleship:
            target.tap()
            try read("All five are placed. Now turn one")
            try control("A9: Destroyer").tap()
            return "Your fleet is ready."
        case .quoridor:
            target.tap()
            return "Your pawn is on e2."
        case .wordTiles:
            try place(target, on: "g8, empty", expecting: "C 3, g8")
            try place(control("A, 1 point", exact: true), on: "★, h8, start, double word, empty",
                      expecting: "A 1, h8")
            try place(control("T, 1 point", exact: true), on: "i8, empty", expecting: "T 1, i8")
            try control("Play word", exact: true).tap()
            return "The centre doubled your opening word"
        case .hearts:
            target.tap()
            return "Clubs led the trick."
        case .pong:
            // Touch-down sets the left paddle target. The incoming ball is at y=290 of 800.
            try point(target, x: 0.25, y: 290.0 / 800).tap()
            return "Your paddle sent the ball back"
        case .lightCycles:
            let lower = try point(target, x: 0.5, y: 0.65)
            let upper = try point(target, x: 0.5, y: 0.35)
            lower.press(forDuration: 0.12, thenDragTo: upper)
            return "Comet turned and left a solid trail"
        }
    }

    private func place(_ tile: XCUIElement, on cell: String, expecting placed: String) throws {
        tile.tap()
        try control(cell, exact: true).tap()
        try read("\(placed), your tentative tile")
    }
}
#endif
