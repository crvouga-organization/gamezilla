@domain:app-shell
Feature: Play chess by listening and typing
  A player who cannot see the board can start a game against the computer
  and keep their place while listening to the reply.

  Rule: Only a legal opening move passes the turn to the bot

    Background:
      Given Alice has started a space as a connected guest

    Scenario: A legal move gets an answer
      When Alice starts Chess with the keyboard and types "e4"
      Then Alice hears the black reply and can type her next move
      And nothing about Alice has left her device

    Scenario: A pawn cannot skip three squares
      When Alice starts Chess with the keyboard and types "e5"
      Then Alice hears the move is illegal and can correct it on the same board
