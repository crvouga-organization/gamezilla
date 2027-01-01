@domain:play
Feature: Game sessions with the keyboard alone and by listening
  When someone uses the keyboard alone or listens to the app, they want to choose the sides and follow the game session, so game sessions stay open to them.

  While playing, watching, reviewing a game or learning, Alice can keep her place
  on the board. At the same available size and with the same board shape,
  the drawn board keeps its position and size throughout every update, including
  the frames between states. Each edge and dimension stays within one CSS pixel.
  Changing turns, clocks, players, messages, move history or controls, opening
  and closing a result, and returning to play must preserve the board. Long
  content remains reachable by scrolling. Resizing the viewport lets the board fit
  the new space.

  When Alice can choose a move, Tab stops once in the move list, on the move
  shown on her board or the first listed move at the start. The arrow keys
  move focus in play order. Home and End focus the first and last listed
  moves. Moving focus leaves the displayed position unchanged. Enter or Space
  chooses the focused move. Tab and Shift+Tab leave the list. A read-only
  list still scrolls.

  Rule: The keyboard alone can set up and start a ready game session
    No counter-example: the keyboard is another way to make the same choices; every refusal stays the same.

    Scenario: A creator closes a side with the keyboard alone
      Given Alice is setting up a game session
      When Alice closes the second side with the keyboard alone
      Then the second side is closed

    Scenario: A creator starts with the keyboard alone
      Given Alice is setting up a game session with Bob on the second side
      And Alice and Bob are ready for the game session
      When Alice starts the game session with the keyboard alone
      Then Alice sees the game session under way with the first side to move

  Rule: Listening describes the sides, readiness and result
    No counter-example: the descriptions belong to the choices and the result, and nobody can take them away.

    Scenario: The choices are described to a person listening
      Given Alice is setting up a game session against a bot
      When Alice listens to the game session
      Then Alice hears the first side is Alice and the second side is a bot
      And Alice hears whether the game session can start

    Scenario: The finished result is described to a person listening
      Given Alice has a finished game session
      When Alice listens to the game session
      Then Alice hears the game session's result
