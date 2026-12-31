@domain:chess
Feature: Start chess against a bot at a familiar time control
  Alice wants to start a practice game without entering minutes and seconds each time.

  Rule: A preset starts play immediately while Custom leaves the board unstarted

    Scenario: Alice picks a clock in one press
      Given Alice is choosing how to play chess
      When Alice starts a bot game with the 5+3 preset
      Then Alice plays a bot with five minutes and three seconds added per move

    Scenario: Alice returns to her last preset
      Given Alice is choosing how to play chess
      When Alice starts a bot game with the 5+3 preset
      And Alice leaves that practice board
      Then Alice sees 5+3 marked as her last chess preset

    Scenario: Alice wants different settings
      Given Alice is choosing how to play chess
      When Alice opens custom bot setup
      Then Alice can change the settings before starting the chess game
