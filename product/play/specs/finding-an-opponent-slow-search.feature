@domain:games
Feature: Make use of a slow search for an opponent
  When few people are looking for the game Alice chose, she wants to know why she waits and what she can do meanwhile, so waiting never feels like wasted time. Nothing offered here ends her search unless she picks another clock herself.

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

  Rule: A person may play a practice game while their search goes on
    No counter-example: practicing never pauses, restarts or ends a search.

    Scenario: Alice practices while she waits
      Given Alice is seeking an opponent for the game at 5+0
      When Alice starts a practice game
      Then Alice sees it is her turn in the practice game
      And Alice is still waiting with her same search

    Scenario: Alice stops practicing
      Given Alice is seeking an opponent for the game at 5+0
      And Alice has started a practice game
      When Alice stops practicing
      Then Alice sees no practice game
      And Alice is still waiting with her same search

  Rule: A practice game gives way to the matched game
    No counter-example: a matched game never waits for a practice game to finish.

    Scenario: An opponent is found while Alice practices
      Given Alice and Bob are seeking an opponent for the game at 5+0
      And Alice has started a practice game
      When they are paired
      Then Alice and Bob receive the same new game on opposite sides
      And Alice sees no practice game

  Rule: Another clock is offered only where somebody is waiting now

    Scenario: Bob is waiting at another clock
      Given Bob is seeking an opponent for the game at 10+0
      When Alice seeks an opponent for the game at 5+0
      Then Alice is offered to search at 10+0 instead

    Scenario: Nobody is waiting at another clock
      Given Alice is the only person seeking an opponent for the game at 5+0
      When 30 seconds pass
      Then Alice is offered no other clock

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
