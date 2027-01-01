@domain:app-shell
Feature: Open a board from a link
  Someone who follows a link to a game, or presses Play now on the installed
  app's icon, came to play. They get a board that is ready for their first
  move, without choosing a space, a game or a setting on the way.

  Rule: A link to a game is a board ready to play
    If the named game is missing, the installed app offers a way home
    without starting another game. This applies at launch and while open.

    Scenario: A new guest follows a link to Chess
      Given Alice has opened the app as a guest
      When Alice follows the play link for "chess"
      Then Alice has an untouched chessboard and the first turn
      And nothing about Alice has left her device

    Scenario: A new player who just signed in follows a link to Chess
      Given Alice has just signed in on a new device
      When Alice follows the play link for "chess"
      Then Alice has an untouched chessboard and the first turn

    Scenario: A link names a game the app does not have
      Given Alice has opened the app as a guest
      When Alice follows the play link for "ludo"
      Then Alice is told this game isn't here and can go home

  Rule: Play now goes back to the game played last

    Scenario: A new guest who has not played gets Chess
      Given Alice has opened the app as a guest
      When Alice asks to play now from the app's icon
      Then Alice has an untouched chessboard and the first turn

    Scenario: A returning player gets a new Connect Four board
      Given Alice has opened the app as a guest
      And Alice has finished a Connect Four game and reopened the app
      When Alice asks to play now from the app's icon
      Then Alice has an empty Connect Four board and the first turn

  Rule: A game under way is shown again, never replaced

    Scenario: Play now returns to the game that was left
      Given Alice has opened the app as a guest
      And Alice has left a Chess game after playing e4
      When Alice asks to play now from the app's icon
      Then Alice sees e4 still on the board

    Scenario: A link to another game leaves the one under way alone
      Given Alice has opened the app as a guest
      And Alice has left a Chess game after playing e4
      When Alice follows the play link for "connect-four"
      Then Alice is told a game of Chess is still under way
      And Alice sees e4 still on the board
