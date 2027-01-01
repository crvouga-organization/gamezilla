@domain:app-shell
Feature: Play from the lobby
  The lobby is about spaces. Somebody who has none yet may have come only to
  play, so an empty lobby also starts a game for them. It names no game, and
  every other game is picked inside a space or found by its name.

  Rule: An empty lobby is one press away from a board that is ready to play

    Scenario: A new guest starts playing at once
      Given Alice has opened the app as a guest
      When Alice requests an immediate game from the lobby
      Then Alice has an untouched chessboard and the first turn

    Scenario: A new player who just signed in starts playing at once
      Given Alice has just signed in on a new device
      When Alice requests an immediate game from the lobby
      Then Alice has an untouched chessboard and the first turn

  Rule: The lobby offers spaces, never a list of games

    Scenario: A guest's empty lobby offers a new space and names no game
      Given Alice has opened the app as a guest
      Then Alice's lobby offers a new space and names no game

    Scenario: A lobby with a space offers only spaces
      Given Alice has opened the app as a guest
      When Alice requests an immediate game from the lobby
      Then Alice has an untouched chessboard and the first turn
      And Alice's lobby lists her space and offers no Play now
