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
      And Alice can try "Nf6" as "Indian Defense" from local opening names without public results

  Rule: Compare replies with at least 100 games by the moving side's share of points

    Scenario: A rare reply with a perfect record stays in the full list only
      Given Alice has a public sample after "e4" where Black scored 52 percent in 250 games with e5, 65 percent in 100 games with e6 and won all 99 games with c6
      When Alice explores replies to "e4"
      Then Alice finds the most played replies in order "e5 e6 c6"
      And Alice finds the replies ranked by share of points in order "e6 e5"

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
      And Alice can try "Nf6" as "Indian Defense" from local opening names without public results
