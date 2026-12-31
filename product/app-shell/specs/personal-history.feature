@domain:app-shell
Feature: Finding my games on this device
  Alice wants to compare her results with a friend across games, even offline.

  Background:
    Given Alice's history has a win over Bob in Connect Four, a loss on time to Bob in Chess and an imported Chess win over Carol

  Scenario: A friend's record includes every game they played together
    When Alice compares her games with Bob
    Then their two games show a win in one game and a loss on time in the other

  Scenario: Searching combines a name and a result
    When Alice searches her games for "Bob won"
    Then only Alice's victory over Bob is found

  Scenario: No opponent meets both conditions
    When Alice searches her games for "Carol timeout"
    Then none of Alice's games is found

  Scenario: An imported game is still searchable by opening and time control
    When Alice searches her games for "imported Italian 3+2"
    Then only the imported Chess win is found
