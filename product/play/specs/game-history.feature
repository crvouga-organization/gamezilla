@domain:play
Feature: History and review of every game
  When Alice finishes a game, she wants its history and every move reviewable the same way in every game, so each result stays understandable.

  Rule: Review shows a played move without changing the game

    Scenario: A played move can be reviewed
      Given Alice has a finished game session
      When Alice reviews the third move
      Then Alice sees the board after three moves
      And the finished game session is unchanged

    Scenario: The starting position of a finished game can be reviewed
      Given Alice has a finished game session
      When Alice reviews the starting position
      Then Alice sees the game's starting position
      And the finished game session is unchanged

    Scenario: A watcher reviews the starting position of a finished game
      Given Carol watched Alice's victory over Bob
      When Carol reviews the starting position
      Then Carol sees the game's starting position

    Scenario: A move that was not played cannot be reviewed
      Given Alice has a finished game session
      When Alice reviews a move that was not played
      Then Alice is told that move was not played

  Rule: A game's statistics count that game alone

    Scenario: A victory counts in the game's statistics
      Given Alice has won a game session
      When Alice opens the game's history
      Then Alice sees her victory and its participants

    Scenario: A victory in another game is not counted in this game's statistics
      Given Alice has won a game session of another game
      When Alice opens the game's history
      Then Alice sees no victories

  Rule: A finished game stays with the people who played it
    Alice can choose “With takebacks” even when none of her 50 most recent friend games used one.
    History reports that none of the loaded games fit the filter and lets her load older games with the filter applied.
    When Alice lost the next game after a takeback, the number of games she lost rises from zero to one.
    Clearing the filter keeps all 51 games available.

    Scenario: A victory and its achievement outlive the space they were earned in
      Given Alice has won a game session
      And Alice has stopped the space
      And Alice opens the game's history in another space
      And Alice sees her victory and its participants
      When Alice opens their profile after playing
      Then Alice sees Better together among their earned achievements

    Scenario: After the space closes Alice can review her win and see her friend's achievement
      Given Alice and Bob are friends
      And Alice has won a game session
      And Alice has stopped the space
      And Alice reviews her victory in another space
      And Alice sees the board as it was when she won
      When Alice and Bob open each other's profile after playing
      Then Alice sees Better together among Bob's earned achievements

    Scenario: A person who only watched keeps no game
      Given Carol watched Alice's victory over Bob
      And Carol has left the space
      And Carol opens the game's history in another space
      And Carol sees an empty history
      When Carol opens their profile after playing
      Then Carol sees Better together as a goal

    Scenario: A victory shows on the other person's profile from both sides
      Given Alice has won a game session
      When Alice and Bob open each other's profile after playing
      Then Alice sees that she won 1 and Bob won 0 of their games
      And Bob sees that he won 0 and Alice won 1 of their games
      And Alice sees 1 finished game, 0 wins and 0 draws on Bob's profile
      And Bob sees 1 finished game, 1 win and 0 draws on Alice's profile

  Rule: Players can take their own games with them

    Scenario: A player can download a finished game from history
      Given Alice has won a game session
      When Alice opens the game's history
      And Alice opens the history choices
      Then Alice can download her game history on this device

    Scenario: A guest can open a game file with no games of their own
      Given Carol watched Alice's victory over Bob
      And Carol has left the space
      When Carol opens the game's history in another space
      And Carol opens the history choices
      Then Carol can open a game file without a history download
