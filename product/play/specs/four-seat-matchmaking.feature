@domain:games
Feature: Find four participants and agree to another game
  When Alice seeks a four-player game, she wants compatible participants and a fair rematch, so everyone plays the same game and agrees to play again.

  Rule: A four-player matched game needs four compatible participants
    No counter-example: the first three people keep waiting until the fourth person joins.

    Scenario: The fourth compatible person completes the matched game
      Given Alice, Bob and Carol are seeking the same four-player game
      When Dave seeks that same four-player game
      Then all four people have one matched game with four distinct sides

  Rule: Every person must agree to a matched-game rematch and sides rotate

    Scenario: The last rematch agreement starts a new game with rotated sides
      Given Alice, Bob, Carol and Dave have a finished four-player matched game
      And Alice has offered a rematch accepted by Bob and Carol
      When Dave accepts the rematch
      Then all four people have a new matched game with the same clock settings
      And each person has the next side in the declared turn order

    Scenario: Partial rematch agreement creates no new game
      Given Alice, Bob, Carol and Dave have a finished four-player matched game
      And Alice has offered a rematch accepted by Bob
      When Carol accepts the rematch
      Then the finished matched game is still awaiting Dave's rematch agreement

  Rule: Withdrawal before the first move draws a four-player matched game
    No counter-example: all three remaining participants receive a draw when the fourth withdraws.

    Scenario: Account deletion before any first move draws the matched game
      Given Alice, Bob, Carol and Dave have a new four-player matched game
      And Alice has reviewed the consequences of account deletion
      When Alice confirms account deletion
      Then Bob, Carol and Dave see the matched game is drawn because a participant withdrew
