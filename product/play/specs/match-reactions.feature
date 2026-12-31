@domain:play
Feature: Friendly reactions in a matched game
  Players want to acknowledge each other without receiving typed messages or
  adding anything to the game record. During play each person can choose up to
  three fixed phrases at least 12 seconds apart, on their own turn.

  Scenario: A reaction leaves the turn with the sender
    Given Alice has the first side against Bob in a new matched game
    When Alice sends the Well played reaction
    Then Bob sees the reaction "Well played"
    And it is Alice's turn

  Scenario: A player wants quiet
    Given Alice has the first side against Bob in a new matched game
    When Alice sends the Well played reaction
    Then Bob sees the reaction "Well played"
    When Bob mutes reactions
    Then Bob sees only the option to unmute reactions
    And it is Alice's turn

  Scenario: Say goodbye once the game is over
    Given Bob has resigned the matched game after their first moves
    When Alice sends the Good game reaction
    Then Bob sees the reaction "Good game"
    And both people still see Alice won the matched game
