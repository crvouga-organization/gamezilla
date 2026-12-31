@domain:chess
Feature: Compare public results while studying an opening
  Alice wants to understand how popular replies have fared before trying one
  in study or in a finished game's review.

  Rule: Count each draw as half a point for the side choosing a move

    Scenario: Black compares replies to the king's pawn
      Given Alice has a public sample after "e4" with 30 Black wins, 10 draws and 10 White wins for "c5"
      When Alice explores replies to "e4"
      Then Alice finds "c5" played 50 times with 70 percent of the points for Black

    Scenario: A position outside the public sample has no public results
      Given Alice has a public sample after "e4" with 30 Black wins, 10 draws and 10 White wins for "c5"
      When Alice explores replies to "d4"
      Then Alice finds no public moves for this position

  Rule: Reuse previously opened positions offline

    Scenario: The same position is available after losing the connection
      Given Alice has a public sample after "e4" with 30 Black wins, 10 draws and 10 White wins for "c5"
      When Alice explores replies to "e4"
      And Alice explores replies to "e4" without a connection
      Then Alice finds "c5" played 50 times with 70 percent of the points for Black
      And Alice has requested just one public opening file

    Scenario: An offline miss is distinct from a position without games
      Given Alice has a public sample after "e4" with 30 Black wins, 10 draws and 10 White wins for "c5"
      When Alice explores replies to "e4"
      And Alice explores replies to "d4" without a connection
      Then Alice cannot load the public games for this position
