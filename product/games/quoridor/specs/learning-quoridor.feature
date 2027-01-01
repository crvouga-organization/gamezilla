@domain:quoridor
Feature: Learn Quoridor on a practice board
  When Alice is new to Quoridor, she wants to try its moves in private, so she can learn before playing with others.
  In the tied race, South must finish in two turns. In the opposite-edge corridor challenge, South must add at least three steps to North’s shortest route without slowing any other pawn.

  Rule: A practice step advances after the player makes the move it teaches

    @regression:quoridor-how-to-play-only-text
    Scenario: South moves a pawn in the Classic Quoridor lesson
      Given Alice has chosen Classic Quoridor for her space
      When Alice opens its lesson
      Then Alice can move South's pawn from e1 to e2 on the practice board

    Scenario: Alice can try the forward move again after moving sideways
      Given Alice is practising South's first move
      When Alice moves the practice pawn to d1
      Then Alice can still try South's forward move from e1

    Scenario: Making the forward move unlocks the next practice step
      Given Alice is practising South's first move
      When Alice moves the practice pawn to e2
      Then Alice can continue to the lesson on placing a wall

  Rule: Retry accepts a move tied for the best route evaluation

    Scenario: Two jumps can be prepared from the same Classic position
      Given Alice is retrying a Classic Quoridor jump with d8 suggested
      When Alice moves to e7 instead in her Quoridor retry
      Then the retry accepts her equally strong setup

    Scenario: A slower route remains open for another try
      Given Alice is retrying a Classic Quoridor jump with d8 suggested
      When Alice moves to c7 instead in her Quoridor retry
      Then the slower setup remains unsolved after the retry

  Rule: Retry hints reveal the suggested move one clue at a time

    Scenario: The final clue follows the exercise when another setup is equally strong
      Given Alice is retrying a Classic Quoridor jump with e7 suggested
      When Alice requests each hint for her Quoridor retry
      Then the hints narrow from an area to her pawn on d7 and finally the suggested e7
