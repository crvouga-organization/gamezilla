@domain:developer-tools
Feature: Following a match onto the chessboard
  Players need a real opponent before play and control over their moves and personal marks.

  Rule: Only a complete match can open and only legal moves can change the position

    Scenario: A complete general match hands into chess play
      When Alice waits alone for a five-minute game until her rating range widens and Bob requests the same time control
      Then both players open the same new chess game and their original waits identify that game

    Scenario: Board gestures, promotion and personal marks stay on their board
      When Alice tries an illegal pawn drop, promotes to a knight and draws and clears a personal arrow
      Then the board keeps the knight on a8 and reports only the promotion
