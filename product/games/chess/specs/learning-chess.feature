@domain:chess
Feature: Learn on a practice board how a won game can slip away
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

  Rule: The first pawn move is enough to try a game

    Scenario: A legal shorter push gets a tip and another try
      Given Alice is practising her first pawn move
      When Alice moves the practice pawn from e2 to e3
      Then Alice hears why a single step works and how to try two
      And Alice can still move the practice pawn from e2

    Scenario: One lesson leads straight into an easy game
      Given Alice is practising her first pawn move
      When Alice moves the practice pawn from e2 to e4
      And Alice chooses to play the computer from the lesson
      Then Alice has the first move in an easy chess game
