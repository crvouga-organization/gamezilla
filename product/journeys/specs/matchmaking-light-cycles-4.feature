@domain:journeys @synthetic
Feature: Automatic matchmaking for light-cycles-4
  When players want to meet in a game, they need every seat to reach the same board promptly.

  Rule: Filling the last seat delivers one shared match

    Scenario: All players reach their own sides in light-cycles-4
      When the last monitor searches for a light-cycles-4 match
      Then every monitor sees the same ongoing match with a distinct side within 5 seconds
