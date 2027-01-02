@domain:app-shell
Feature: Play from Explore
  Spaces shows only the player's own spaces. Explore lists every game to
  browse and choose, with or without a space.

  Rule: A game chosen in Explore opens a board that is ready to play

    Scenario: A new guest starts playing at once
      Given Alice has opened the app as a guest
      When Alice chooses Chess from Explore
      Then Alice has an untouched chessboard and the first turn

    Scenario: A new player who just signed in starts playing at once
      Given Alice has just signed in on a new device
      When Alice chooses Chess from Explore
      Then Alice has an untouched chessboard and the first turn

  Rule: Games stays available while Spaces shows spaces

    Scenario: A guest's empty lobby offers a new space and names no game
      Given Alice has opened the app as a guest
      Then Alice's lobby offers a new space and names no game

    Scenario: A guest with a space can still browse games
      Given Alice has opened the app as a guest
      When Alice chooses Chess from Explore
      Then Alice has an untouched chessboard and the first turn
      And Alice's lobby lists her space and Explore still offers games
