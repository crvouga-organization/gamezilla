@domain:app-shell
Feature: Continuing a matched chess game
  Matched players want to know whether play can continue after a draw offer, disconnection or rematch.

  Rule: Both players see the same outcome and moves

    Scenario: A multiplayer draw offer does not freeze play
      When White returns to a five-minute game after offering a draw and the players make the moves e4 and e5
      Then the offer survives e4 and ends on e5 with the game still in progress

    Scenario: Offering the multiplayer draw back accepts it
      When White returns to a five-minute game with a draw pending and Black offers a draw back
      Then both players have a draw by agreement

    Scenario: Multiplayer search, game and rematch form one journey
      When after e4 and e5 Alice’s opponent resigns and accepts her rematch
      Then both players can play the opening again on a new board

    Scenario: Returning to multiplayer sees the completed outcome
      When Alice loses connection, her opponent resigns and Alice reconnects to review the moves
      Then Alice can return from the earlier position to her winning result
