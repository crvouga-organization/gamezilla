@domain:app-shell
Feature: Find a game by name
  When someone looks for a game by typing its name, they want the game itself
  as the first answer, so they can start playing from where they looked.

  Rule: A game answers a search for its name, whether or not a person does

    Scenario: A guest finds Connect Four and starts playing
      Given Alice has opened the app as a guest
      When Alice types "connect" into people search and chooses Connect Four
      Then Alice has an empty Connect Four board and the first turn

    Scenario: A name no game has finds no game
      Given Alice has opened the app as a guest
      When Alice types "jordan" into people search
      Then Alice is shown no game
