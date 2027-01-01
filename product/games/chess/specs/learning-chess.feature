@domain:chess
Feature: Learn on a practice board and try a game against the computer
  Alice wants to try a first move and play a game without finishing a course.
  Later she can try a finish on a practice board to tell checkmate from stalemate before a real game depends on it.
  In the stalemate lesson White has a king on b6 and a queen on d7. Black has only a king on a8.

  Rule: A practice move that would throw the win away is named, and the player can try again

    Scenario: Leaving Black without a legal move is explained as a stalemate
      Given Alice is practising how to avoid a stalemate
      When Alice moves the practice queen to c7
      Then Alice is told that the move would be a stalemate
      And Alice can still move the practice queen from d7

    Scenario: Checkmate finishes the lesson
      Given Alice is practising how to avoid a stalemate
      When Alice moves the practice queen to d8
      Then Alice can continue to the lesson on promoting a pawn

  Rule: After a game the review can show a missed checkmate from the position where it was possible

    Scenario: Black developed a knight instead of giving checkmate
      Given Alice has recorded f3 e5 g4 and Black played Nc6
      When Alice reviews Black’s missed checkmate
      Then the explanation shows 2... Qh4# from before the knight move

  Rule: Chess Study explains how checkmate closes the king's escape squares

    Scenario: The queen's diagonal and White's own pieces close the first rank
      Given Alice reaches checkmate after f3 e5 g4 Qh4 in Chess Study
      When Alice inspects the king squares in Chess Study
      Then Alice sees the queen on h4 checking the king on e1
      And Alice sees that f2 is attacked while her queen occupies d1
      And Alice cannot start King of the Hill or Three-Check from checkmate

  Rule: The first pawn move is enough to try a game

    Scenario: A legal shorter push gets a tip and another try
      Given Alice is choosing how to play chess
      When Alice opens the first pawn lesson
      And Alice moves the practice pawn from e2 to e3
      Then Alice hears why a single step works and how to try two
      And Alice can still move the practice pawn from e2

    Scenario: One lesson leads straight into an easy game
      Given Alice is choosing how to play chess
      When Alice opens the first pawn lesson
      And Alice moves the practice pawn from e2 to e4
      And Alice chooses to play the computer from the lesson
      Then Alice has the first move in an easy chess game
      And Alice can ask for a lesson from the board

    Scenario: An easy game after a lesson ignores a previous clock preset
      Given Alice is choosing how to play chess
      And Alice starts a bot game with the 5+3 preset
      And Alice leaves that practice board for the chess choices
      When Alice opens the first pawn lesson
      And Alice moves the practice pawn from e2 to e4
      And Alice chooses to play the computer from the lesson
      Then Alice has the first move in an easy chess game
      And Alice plays without a clock
