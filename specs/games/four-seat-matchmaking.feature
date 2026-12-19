@domain:games
Feature: Find four participants and agree to another game
  When Alice seeks a four-player game, she wants compatible participants and a fair rematch, so everyone plays the same game and agrees to play again.

  Rule: The fourth compatible person completes the matched game
    No counter-example: fewer than four compatible participants cannot fill four sides.

    Scenario: Four people find each other with the game's default choice
      Given Alice, Bob and Carol are seeking the same four-player game
      When Dave seeks that four-player game
      Then all four people have one matched game with four distinct sides

  Rule: Every person must agree to a matched-game rematch and sides rotate

    Scenario: The last rematch agreement starts a new game with rotated sides
      Given Alice, Bob, Carol and Dave have a finished four-player matched game
      And Alice has offered a rematch accepted by Bob and Carol
      When Dave accepts the rematch
      Then all four people have a new matched game at the same clock choice
      And each person has the next side in the declared turn order

    Scenario: Partial rematch agreement creates no new game
      Given Alice, Bob, Carol and Dave have a finished four-player matched game
      And Alice has offered a rematch accepted by Bob
      When Carol accepts the rematch
      Then the finished matched game is still awaiting Dave's rematch agreement

  Rule: Withdrawal draws a four-player matched game even before the first moves
    No counter-example: after withdrawal there is no rule that chooses one of three remaining players as the winner.

    Scenario: Account deletion before any first move draws the matched game
      Given Alice, Bob, Carol and Dave have a new four-player matched game
      And Alice has reviewed the consequences of account deletion
      When Alice confirms account deletion
      Then Bob, Carol and Dave see the matched game is drawn because a participant withdrew
