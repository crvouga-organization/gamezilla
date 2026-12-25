@domain:app-shell
Feature: Agreeing and finishing a chess Game Session
  Players need the board, readiness and result to reflect the people, moves and time in this particular game.

  Rule: Only a valid agreement, move or elapsed deadline changes the game

    Scenario: A Game Session draw refusal needs the sender's next move
      When White tries to repeat a declined draw offer before and after playing e4
      Then the offer is refused until e4 and Black then has a new offer

    Scenario: A Game Session clock needs mating material for a win
      When White offers a draw and runs out of time against a bare king
      Then the Game Session is drawn without Black accepting the offer

    Scenario: A Game Session with a bot uses the same readiness and play flow
      When a guest agrees to play Black’s bot, opens with e4, resigns after the reply and reviews e4
      Then the guest returns to the two moves and Black’s win by resignation

    Scenario: An invited participant agrees to the current Game Session
      When a host invites another player to take Black and both confirm the agreed choices
      Then the host starts the same game for both players with White to move

    Scenario: An early away claim cannot steal a Game Session
      When the host claims a win after Black has been away for 59 seconds and again at 60 seconds
      Then the first claim leaves the board in play and the second awards White the win
