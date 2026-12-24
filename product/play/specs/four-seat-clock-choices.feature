@domain:games
Feature: Choose a clock for a four-player matched game
  When a person chooses a clock, they want all four people to play at the same pace and see the same result if the opening move expires.

  Rule: All four people must choose the same clock

    Scenario: Matching clocks complete a four-player game
      Given Alice, Bob and Carol are seeking the same four-player game at 5+0
      When Dave seeks that four-player game at 5+0
      Then all four people have one matched game with four distinct sides

    Scenario: A different clock choice cannot complete the matched game
      Given Alice, Bob and Carol are seeking the same four-player game at 5+0
      When Dave seeks that four-player game at 3+0
      Then no four-player matched game starts

  Rule: Missing the first move draws the four-player matched game
    No counter-example: all four people receive a draw when the first side runs out of time before moving.

    Scenario: The first side runs out of time before moving
      Given Alice, Bob, Carol and Dave have a new four-player matched game at 5+0
      When 30 seconds pass
      Then all four people see the matched game is drawn because the first side missed the first move
