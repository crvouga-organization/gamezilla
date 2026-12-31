@domain:chess
Feature: Check a chess move before sharing it
  Alice wants to catch a slip on her phone without spending time on every move in a fast game.

  Rule: The clock sets the initial choice

    Scenario: Blitz moves go straight through
      Given Alice is White against Bob with the default move setting at 5+0
      When Alice picks e2 then e4 on her matched chessboard
      Then both players see only the chess move e2e4

    Scenario: A classical move stays on the device until confirmed
      Given Alice is White against Bob with the default move setting at 30+0
      When Alice picks e2 then e4 on her matched chessboard
      Then Alice can confirm her move and both shared boards are unchanged
      When Alice confirms her chess move
      Then both players see only the chess move e2e4

    Scenario: A daily move can be cancelled
      Given Alice is White against Bob with the default move setting at 1d
      When Alice drags e2 to e4 on her matched chessboard
      Then Alice can confirm her move and both shared boards are unchanged
      When Alice cancels her chess move
      Then Alice sees her pawn back on e2 and both shared boards are unchanged

  Rule: Only the final choice is sent

    Scenario: Change the chosen piece
      Given Alice is White against Bob with the default move setting at 30+0
      When Alice picks e2 then e4 on her matched chessboard
      And Alice cancels her chess move
      And Alice drags d2 to d4 on her matched chessboard
      And Alice confirms her chess move
      Then both players see only the chess move d2d4

    Scenario: Promote to a knight
      Given Alice is White against Bob with the default move setting at 30+0
      And Alice can promote on a8 in the matched game
      When Alice picks a7 then a8 on her matched chessboard
      And Alice chooses a knight on her matched chessboard
      Then Alice can confirm her move and both shared boards are unchanged
      When Alice confirms her chess move
      Then both players see only the chess move a7a8n

    Scenario: The clock keeps running during confirmation
      Given Alice is White against Bob with the default move setting at 30+0
      And Alice has a running chess clock after two knight moves
      And Alice has 1 second left on White's multiplayer clock on her turn
      When Alice picks e2 then e4 on her matched chessboard
      Then Alice can confirm her move and both shared boards are unchanged
      When one second passes in multiplayer chess
      Then the multiplayer game is still won by Bob because White ran out of time
      And Alice has no chess move left to confirm

  Rule: A signed-in player's choice follows their account
    No counter-example: a player's saved choice applies on each device.

    Scenario: Keep confirmation on for every clock on another device
      Given Alice is signed in
      And Alice opens chess settings
      When Alice chooses to confirm every chess move
      And Alice's account opens on another device
      Then Alice's other device shows Always for move confirmation
