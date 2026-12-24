@domain:games
Feature: Keep earlier game sessions through a rematch
  When a game session finishes, people want its moves and result kept, so a new game session never replaces what they already played.

  Rule: A new game session and a rematch keep the earlier move list and result

    Scenario: A rematch leaves the earlier resignation available to review
      Given Alice has resigned a game session after her first move
      When Alice and Bob agree to a rematch
      Then the earlier game session still shows her move and its resignation
      And the new game session has no moves

    Scenario: A new game session cannot overwrite unfinished moves
      Given Alice and Bob have a game session after Alice's first move
      When Alice creates a game session
      Then Alice is told the game session must finish or be cancelled first
      And the move list still shows no further move

  Rule: A rematch between people starts at once when everyone who played has agreed, and never before

    Scenario: One person asking starts nothing and offers the other a choice
      Given Alice has a finished game session
      When Bob asks for a rematch
      Then Alice is offered a rematch by Bob
      And the finished game session is unchanged

    Scenario: The last agreement starts the rematch
      Given Alice has a finished game session
      And Bob has asked for a rematch
      When Alice asks for a rematch
      Then the game session is under way
      And the new game session has the sides swapped and no moves

    Scenario: Turning down a rematch tells the other who did
      Given Alice has a finished game session
      And Bob has asked for a rematch
      When Alice turns down the rematch
      Then Bob sees that Alice turned down the rematch
      And the finished game session is unchanged

    Scenario: A watcher cannot ask for a rematch
      Given Alice has a finished game session
      And Carol is in Alice's space
      When Carol asks for a rematch
      Then Carol is told she is not a participant
      And the finished game session is unchanged

  Rule: Against a bot one person's request starts the rematch
    No counter-example: a bot has nothing to agree to.

    Scenario: A rematch against a bot skips setting up
      Given Alice has a game session under way against a bot
      And Alice has resigned the game session
      When Alice asks for a rematch
      Then the game session is under way

  Rule: A rematch keeps the people still in the space and the bots, and no invitation

    Scenario: A departed participant leaves an open side in the rematch
      Given Alice has a finished game session
      And Bob has left the game session's space
      When Alice asks for a rematch
      Then a new game session is being set up with no moves
      And the first side is open
      And the second side is Alice

    Scenario: A cancelled invitation is not kept by the rematch
      Given Alice has a cancelled game session that invited Bob to the second side
      When Alice asks for a rematch
      Then a new game session is being set up with no moves
      And the first side is open
      And the second side is Alice
      And neither side has an invitation
