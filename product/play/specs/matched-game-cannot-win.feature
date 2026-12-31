@domain:play
Feature: A victory given in a matched game needs a side that can still win
  When a person runs out of time or stays away in a matched game, both people want the result to follow what the board still allows, so a side that cannot win is never given a victory.

  Rule: Running out of time is a draw when the other side cannot win
    No counter-example: the board decides the result, and nobody can choose a victory it cannot give.

    Scenario: Running out of time against a side that cannot win is a draw
      Given Alice has the first side against Bob in a 1+0 matched game where the second side cannot win
      And the first side has one second left
      When 1 second passes
      Then both people see the matched game is drawn because the first side ran out of time

    Scenario: Running out of time in a daily game against a side that cannot win is a draw
      Given Alice has the first side against Bob in a daily game at 1 day per move where the second side cannot win
      And the first side has one day left
      When 1 day passes
      Then both people see the matched game is drawn because the first side ran out of time

    Scenario: The side that can win still wins on time
      Given Alice has the first side against Bob in a 1+0 matched game where the second side cannot win
      And the second side has one second left
      When 1 second passes
      Then both people see Alice won the matched game on time

  Rule: A claim of the win by a side that cannot win is a draw

    Background:
      Given Alice has the first side against Bob in a 5+0 matched game where the second side cannot win

    Scenario: Bob claims the win with a side that cannot win
      Given Alice has been away from the matched game for 60 seconds
      When Bob claims the win of the matched game
      Then Bob sees the matched game is drawn because Alice stayed away

    Scenario: Alice, whose side can still win, claims the win
      Given Bob has been away from the matched game for 60 seconds
      When Alice claims the win of the matched game
      Then Alice sees Bob lost the matched game by staying away
