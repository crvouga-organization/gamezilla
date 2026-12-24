@domain:app-shell
Feature: Play from the lobby
  The lobby is about spaces and nothing else. Someone who wants to play starts
  a space, and picks the game there.

  Rule: The lobby offers spaces, never a game

    Scenario: A guest's lobby offers a new space and no game
      Given Alice has opened the app as a guest
      Then Alice's lobby offers a new space and no game
