@domain:games
Feature: Find four participants with the same clock choice
  When Alice chooses a clock, she wants everyone to play at that pace, so a different choice cannot fill the game.

  Rule: A four-player matched game requires the same game and clock choice for every participant

    Scenario: The fourth compatible person completes the matched game
      Given Alice, Bob and Carol are seeking the same four-player game at 5+0
      When Dave seeks that four-player game at 5+0
      Then all four people have one matched game with four distinct sides

    Scenario: A different clock choice cannot complete the matched game
      Given Alice, Bob and Carol are seeking the same four-player game at 5+0
      When Dave seeks that four-player game at 3+0
      Then no four-player matched game starts

  Rule: An expired clock draws a four-player matched game even before the first moves
    No counter-example: after the clock expires there is no rule that chooses one of three remaining players as the winner.

    Scenario: Missing the first move draws the four-player matched game
      Given Alice, Bob, Carol and Dave have a new four-player matched game at 5+0
      When 30 seconds pass
      Then all four people see the matched game is drawn because the first side missed the first move
