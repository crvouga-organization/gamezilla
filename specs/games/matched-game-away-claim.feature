@domain:games
Feature: Claim the win of a matched game from an opponent who stays away
  When the opponent in a matched game loses the connection or closes the app, a person wants to claim the win after a fair wait or keep waiting for them, so nobody has to sit out the rest of the clock.

  Rule: After 60 seconds away, the opponent may claim the win

    Background:
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves

    Scenario: Alice claims the win after Bob stayed away for 60 seconds
      Given Bob has been away from the matched game for 60 seconds
      When Alice claims the win of the matched game
      Then Alice sees Bob lost the matched game by staying away

    Scenario: A claim after 59 seconds away is refused
      Given Bob has been away from the matched game for 59 seconds
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice

  Rule: Being away never ends a matched game by itself
    No counter-example: only a claim, the clock or the game's own rules finish the matched game of someone who is away.

    Scenario: Bob returns before Alice claims the win
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And Bob has been away from the matched game for 60 seconds
      And Bob is back in the matched game
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is still unfinished

  Rule: A person who is there and thinking never loses to a claim
    No counter-example: a turn may take as long as the person's own clock allows.

    Scenario: Bob thinks about his move for two minutes
      Given Alice has the first side against Bob in a 5+0 matched game after their first moves
      And Alice has made her move
      When 120 seconds pass
      And Alice claims the win of the matched game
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

  Rule: In a daily game, being away gives nobody a win
    No counter-example: a daily game is meant to be left between moves.

    Scenario: Bob is away from a daily game
      Given Alice has the first side against Bob in a daily game at 1 day per move after their first moves
      And Bob's phone is offline
      And 60 seconds have passed in the matched game
      When Alice claims the win of the matched game
      Then Alice is told her opponent may still return
      And the matched game is not over for Alice
