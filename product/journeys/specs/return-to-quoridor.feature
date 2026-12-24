@domain:journeys
Feature: Return to a Classic Quoridor game from the lobby
  When Alice steps away from her board, she wants to find her space in the lobby and continue from the move she just played.

  Rule: Minimizing a space keeps its game under way

    @regression:space-bar-actions-hidden
    Scenario: The host returns to the same board after the bot replies
      Given Alice is playing Classic Quoridor against a bot on a fresh device
      When Alice moves to e2 and sees the bot reply
      When Alice minimizes her space
      Then Alice sees her space in the lobby
      When Alice opens that space from the lobby
      Then Alice sees the same board and turn in her Classic Quoridor game

    Scenario: The host manages the space and comes back to the board
      Given Alice is playing Classic Quoridor against a bot on a fresh device
      And Alice moves to e2 and sees the bot reply
      When Alice shares the space link from the list of people in her space
      Then a guest can join Alice’s game space with the copied link
      When Alice opens her space settings
      Then Alice removes the guest, shares the link again and renames the space to Quoridor club
      When Alice returns from settings to her board
      Then Alice sees the same board and turn in her Classic Quoridor game
