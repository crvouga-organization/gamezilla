@domain:chess
Feature: Find a practice opponent in Chess Study
  Alice wants to try a harder opponent without changing her rating or leaving her study.

  Scenario: Choose a level before playing
    Given Alice is choosing a Chess Study opponent
    When Alice chooses the Summit level and plays White
    Then Alice sees Summit and its estimated practice rating beside the board

  Scenario: Change the opponent without changing level
    Given Alice is choosing a Chess Study opponent
    When Alice chooses the attacking player Kit and plays White
    Then Alice sees Kit at the default level beside the board
    And Kit answers Alice's e4 with c5
