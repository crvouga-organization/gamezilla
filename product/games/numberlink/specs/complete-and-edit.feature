@domain:numberlink
Feature: Complete and edit Numberlink drawings
  When Alice changes a Numberlink drawing, she wants completion to follow full-board coverage, so partial drawings never count as complete.

  Rule: Full-board coverage needs every pair connected and every cell covered

    Scenario: Connecting the last pair completes a covered board
      Given Alice has the Numberlink puzzle "Two rows"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      When Alice draws Numberlink pair "2" through "A2 B2 C2"
      Then Numberlink is complete

    Scenario: Uncovered cells keep connected pairs unfinished
      Given Alice has the Numberlink puzzle "Room below"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      When Alice draws Numberlink pair "2" through "A2 B2 C2"
      Then Numberlink is unfinished because cells remain uncovered

    Scenario: An incomplete pair keeps a covered drawing unfinished
      Given Alice has the Numberlink puzzle "Two rows"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      When Alice draws Numberlink pair "2" through "A2 B2"
      Then Numberlink is unfinished

  Rule: Older endpoint-only puzzles also require full-board coverage

    Scenario: Connecting all pairs keeps a legacy puzzle unfinished when cells are empty
      Given Alice has the Numberlink puzzle "Endpoints only"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      When Alice draws Numberlink pair "2" through "A2 B2 C2"
      Then Numberlink is unfinished because cells remain uncovered

  Rule: Editing or removing one path keeps the other paths
    No counter-example: invalid replacement paths are refused under the drawing rules.

    Background:
      Given Alice has the Numberlink puzzle "Two rows"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      And Alice has drawn Numberlink pair "2" through "A2 B2 C2"

    Scenario: Redrawing a connected pair replaces only its path
      When Alice draws Numberlink pair "1" through "C1 B1"
      Then Numberlink pair "1" has the path "C1 B1"
      And Numberlink pair "2" has the path "A2 B2 C2"
      And Numberlink is unfinished

    Scenario: Removing a path keeps the other connected pair
      When Alice removes Numberlink path "1"
      Then Numberlink pair "1" has no path
      And Numberlink pair "2" is connected

  Rule: A path check names a single path to redraw only when the others can stay

    Scenario: A drawing with two possible solutions keeps the second path intact
      Given Alice has the Numberlink puzzle "Two bends"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      When Alice draws Numberlink pair "2" through "C4 B4 A4"
      Then the Numberlink check finds 6 gaps starting at A2 and suggests redrawing only pair "1"
      And Numberlink pair "2" has the path "C4 B4 A4"

    Scenario: The check identifies an empty cell even when neither path can fill the board alone
      Given Alice has the Numberlink puzzle "Room below"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      When Alice draws Numberlink pair "2" through "A2 B2 C2"
      Then the Numberlink check names the gap at A3 without promising a single redraw

  Rule: A hint can finish an alternative drawing
    No counter-example: a finished board needs no more hints.

    Scenario: Alice bends the upper path instead of the lower one
      Given Alice has the Numberlink puzzle "Two bends"
      And Alice has drawn Numberlink pair "1" through "A1 A2 A3 B3 C3 C2 B2 B1 C1"
      When Alice follows the Numberlink hint
      Then Numberlink pair "1" has the path "A1 A2 A3 B3 C3 C2 B2 B1 C1"
      And Numberlink is complete
      And Numberlink offers no more hints

  Rule: Clearing the board keeps every endpoint and the chosen coverage
    No counter-example: clearing an already cleared board has the same outcome.

    Scenario: A cleared drawing is ready for another solution
      Given Alice has the Numberlink puzzle "Two rows"
      And Alice has drawn Numberlink pair "1" through "A1 B1 C1"
      When Alice clears the Numberlink board
      Then every Numberlink path is removed
      And the Numberlink endpoints and coverage are unchanged

  Rule: Follow the arrow and visit each matching waypoint

    Scenario: A westbound path and a matching waypoint complete the board
      Given Alice has the Numberlink puzzle "Westbound"
      And Alice has drawn Numberlink pair "1" through "C1 B1 A1"
      When Alice draws Numberlink pair "2" through "A2 B2 C2"
      Then Numberlink is complete
