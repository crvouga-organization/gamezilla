@domain:journeys
Feature: Author and play Sokoban packs
  When Alice shares her Sokoban puzzles with Bob, they want building, playtesting, publishing and playing to work together, so Bob plays exactly what Alice made and both keep their work wherever they return.

  Rule: Sokoban play survives closing the app, another device and time offline

    Scenario: Offline Sokoban work is kept and publication waits for the connection
      When Alice edits a Sokoban draft and Bob plays the Sokoban starter pack offline
      And Alice publishes that Sokoban draft while offline
      Then Alice is told publication waits for her connection
      When their connection returns
      Then both people keep their Sokoban work and Bob discovers Alice's Sokoban puzzle
