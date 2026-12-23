@domain:runtime
Feature: Play straight from the lobby
  When someone opens the app to play, they want a board in front of them at
  once, so they can make a move before they learn what a space is.

  Rule: Choosing a game in the lobby starts it against a bot in a space of the person's own

    Scenario: A guest makes a first move with nothing to set up
      Given Alice has opened the app as a guest
      When Alice chooses Chess in her lobby and plays e4
      Then the bot answers e4 legally and gives Alice the turn

    Scenario: A guest who has never connected can play from the lobby too
      Given Alice has opened the app before ever connecting
      When Alice chooses Chess in her lobby and plays e4
      Then the bot answers e4 legally and gives Alice the turn
      And Alice's device is still disconnected

  Rule: The lobby never replaces a game that is under way

    Scenario: Choosing another game returns to the one being played
      Given Alice has opened the app as a guest
      And Alice has played e4 in Chess from her lobby and received a legal bot reply
      When Alice chooses Connect Four in her lobby
      Then Alice is told her Chess game is still under way
      And Alice has exactly the same two moves and the turn
