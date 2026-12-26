@domain:journeys @synthetic
Feature: Automatic matchmaking for quoridor-four
  When players want to meet in a game, they need every seat to reach the same board promptly.

  Rule: Filling the last seat delivers one shared match

    Scenario: All players reach their own sides in quoridor-four
      When the last monitor searches for a quoridor-four match
      Then every monitor sees the same ongoing match with a distinct side within 5 seconds
