@domain:chess
Feature: Learn on a practice board how a won game can slip away
  When Alice is new to chess, she wants to try a finish on a practice board, so she can tell checkmate from stalemate before a real game depends on it.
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
