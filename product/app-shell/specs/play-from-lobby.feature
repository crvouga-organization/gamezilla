@domain:app-shell
Feature: Play from the lobby
  Active shows the player's spaces and offers Play now when there are none.
  The Games tab lets them browse and choose a game with or without a space.

  Rule: An empty lobby is one press away from a board that is ready to play

    Scenario: A new guest starts playing at once
      Given Alice has opened the app as a guest
      When Alice requests an immediate game from the lobby
      Then Alice has an untouched chessboard and the first turn

    Scenario: A new player who just signed in starts playing at once
      Given Alice has just signed in on a new device
      When Alice requests an immediate game from the lobby
      Then Alice has an untouched chessboard and the first turn

  Rule: Games stays available while Active keeps the focus on spaces

    Scenario: A guest's empty lobby offers a new space and names no game
      Given Alice has opened the app as a guest
      Then Alice's lobby offers a new space and names no game

    Scenario: A guest with a space can still browse games
      Given Alice has opened the app as a guest
      When Alice requests an immediate game from the lobby
      Then Alice has an untouched chessboard and the first turn
      And Alice's lobby lists her space and offers no Play now
