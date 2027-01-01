@domain:play
Feature: Make use of a slow search for an opponent
  The board stays ready while Alice waits. She can switch to a clock where another player is waiting.

  Rule: A search that has gone on for 30 seconds says why it is slow

    Scenario: Nobody else is looking for the game
      Given Alice is the only person seeking an opponent for the game at 5+0
      When 30 seconds pass
      Then Alice is told nobody else is looking for the game

    Scenario: The only other person is looking at another clock
      Given Bob is seeking an opponent for the game at 10+0
      And Alice is seeking an opponent for the game at 5+0
      When 30 seconds pass
      Then Alice is told nobody else is looking at her clock

    Scenario: A young search says what happens next
      Given Alice is the only person seeking an opponent for the game at 5+0
      When 5 seconds pass
      Then Alice is told her game starts as soon as an opponent is found

  Rule: Another clock is offered only where somebody is waiting now

    Scenario: Bob is waiting at another clock
      Given Bob is seeking an opponent for the game at 10+0
      When Alice seeks an opponent for the game at 5+0
      Then Alice is offered to search at 10+0 instead

    Scenario: A lone player can reconsider the stakes after half a minute
      Given Alice is the only person seeking an opponent for the game at 5+0
      When 30 seconds pass
      Then Alice is offered no other clock
      And Alice can switch to a rated search
      And Alice sees a casual search

    Scenario: Bob is waiting for a daily game
      Given Bob is seeking an opponent for the game at 3 days per move
      When Alice seeks an opponent for the game at 5+0
      Then Alice is offered no other clock

    Scenario: Alice takes the other clock
      Given Bob is seeking an opponent for the game at 10+0
      And Alice is seeking an opponent for the game at 5+0
      When Alice searches at the clock she is offered
      And they are paired
      Then Alice and Bob receive the same new game on opposite sides

  Rule: A search lasts as long as Alice keeps waiting for it

    Scenario: An opponent arrives during a lesson
      Given Alice is the only person seeking an opponent for the game at 5+0
      And Alice is practising a lesson while she waits
      When Bob seeks an opponent for the game at 5+0
      And they are paired
      Then Alice sees the new game in place of the lesson

    Scenario: Bob arrives after two minutes
      Given Alice is the only person seeking an opponent for the game at 5+0
      When 120 seconds pass
      And Bob seeks an opponent for the game at 5+0
      And they are paired
      Then Alice and Bob receive the same new game on opposite sides
