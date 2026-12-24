@domain:games
Feature: Puzzles offline
  Warehouse basics in Sokoban, Crossroads in Numberlink and Three-rack
  relay in Word Tiles come with the app. They can be played before
  visiting a puzzle library or receiving any puzzles from another person.
  Saved attempts count toward the same pack when its online copy arrives.

  Rated puzzle feeds are separate. An empty feed explains that it needs
  a connection and fills automatically when the connection returns.

  Rule: A rated feed with no saved puzzles recovers on reconnect

    Background:
      Given Alice is signed in

    Scenario: Offline with no puzzles on the device, Alice is told puzzles need a connection
      Given Alice went offline before any puzzles reached their device
      When Alice opens puzzles in their space
      Then Alice is told puzzles need a connection within 15 seconds
      And Alice has no puzzle on the board

    Scenario: Coming back online brings a puzzle to an empty offline feed
      Given Alice went offline before any puzzles reached their device
      And Alice has opened puzzles in their space
      When the connection comes back
      Then Alice has a puzzle on the board within 30 seconds
