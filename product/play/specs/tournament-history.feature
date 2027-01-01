@domain:play
Feature: Review an archived tournament
  When a tournament ends, each entrant wants to see how the final score was earned and replay the game that decided it.

  Rule: Archiving a completed round robin preserves the standings and the games that count

    Scenario: A player replays a loss after the host archives the tournament
      Given Alice and Bob are paired in a round robin tournament
      And Alice has won their only tournament game
      When Alice archives the completed tournament
      Then Bob sees Alice in first place with three points from one game
      And Bob can replay the game from the opening to the win and return to the standings
