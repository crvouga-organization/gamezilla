@domain:play
Feature: Claim a matched game from an opponent who stays away
  When the opponent in a matched game loses the connection or closes the app, a person wants to know how long the wait lasts and then claim the win or a draw, or keep waiting, so nobody has to sit out the rest of the clock and nobody gains by leaving.

  Rule: After 60 seconds away, the opponent may claim the win or a draw

    Background:
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves

    Scenario: Alice claims the win after Bob stayed away for 60 seconds
      Given Bob has been away from the matched game for 60 seconds
      When Alice claims the win of the matched game
      Then Alice sees Bob lost the matched game by staying away

    Scenario: Alice claims a draw instead of the win
      Given Bob has been away from the matched game for 60 seconds
      When Alice claims a draw in the matched game
      Then Alice sees the matched game is drawn because Bob stayed away

    Scenario: Closing the app counts as being away
      Given Bob closed the app 60 seconds ago during the matched game
      When Alice claims the win of the matched game
      Then Alice sees Bob lost the matched game by staying away

    Scenario: A claim after 59 seconds away is refused
      Given Bob has been away from the matched game for 59 seconds
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice

    Scenario: A claim of a draw after 59 seconds away is refused
      Given Bob has been away from the matched game for 59 seconds
      When Alice claims a draw in the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice

  Rule: Both people see how long the wait still lasts

    Background:
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves

    Scenario: Alice sees Bob's time away counted down
      Given Bob has been away from the matched game for 20 seconds
      Then Alice sees that she may claim the win or a draw in 40 seconds

    Scenario: Bob's own device counts down the time he has to return
      Given Bob has been away from the matched game for 20 seconds
      Then Bob sees that Alice may claim the win or a draw before 40 seconds pass

    Scenario: The countdown goes away once Bob returns
      Given Bob has been away from the matched game for 20 seconds
      And Bob is back in the matched game
      Then Alice sees no countdown to a claim

  Rule: Being away never ends a matched game by itself
    No counter-example: only a claim, the clock or the game's own rules finish the matched game of someone who is away.

    Scenario: Bob returns before Alice claims the win
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And Bob has been away from the matched game for 60 seconds
      And Bob is back in the matched game
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is still unfinished

    Scenario: Bob returns on another device
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And Bob closed the app 60 seconds ago during the matched game
      And Bob is back in the matched game on another device
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice

  Rule: Leaving again and again shortens the wait

    Background:
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And Bob has twice come back after 59 seconds away from the matched game

    Scenario: The third absence is over after 15 seconds
      Given Bob has been away from the matched game for 15 seconds
      When Alice claims the win of the matched game
      Then Alice sees Bob lost the matched game by staying away

    Scenario: The third absence still leaves time for a short interruption
      Given Bob has been away from the matched game for 14 seconds
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice

  Rule: A person who is there and thinking never loses to a claim
    No counter-example: a turn may take as long as the person's own clock allows.

    Scenario: Bob thinks about his move for two minutes
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And Alice has made her move
      When 120 seconds pass
      And Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is still unfinished

    Scenario: Bob switches apps on his phone and stays connected
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And Bob has kept the matched game in the background for 60 seconds
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is still unfinished

  Rule: An interruption that cuts off both people wins nobody the matched game
    No counter-example: the wait starts over when the person who claims comes back.

    Scenario: Alice comes back first from an interruption
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And an interruption has kept both people away from the matched game for 60 seconds
      And Alice is back in the matched game
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice

    Scenario: Alice reconnects first after the server restarts
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And the matched game server restarted after 60 seconds with both people away
      And Alice reopens the matched game after the restart
      When Alice claims a draw in the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice

    Scenario: Both people come back from an interruption and play on
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And an interruption has kept both people away from the matched game for 60 seconds
      And Alice is back in the matched game
      And Bob is back in the matched game
      When Alice claims a draw in the matched game
      Then Alice is told her opponent may still return
      And the matched game is still unfinished

  Rule: In a daily game, being away gives nobody a win
    No counter-example: a daily game is meant to be left between moves.

    Scenario: Bob is away from a daily game
      Given Alice has the first side against Bob in a daily game at 1 day per move after their first moves
      And Bob's phone is offline
      And 60 seconds have passed in the matched game
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice
