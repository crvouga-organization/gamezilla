@domain:play
Feature: Play a matched game casually or for a rating
  Before seeking an opponent, a person wants to choose a casual or a rated game, so they can try a game without risking their rating. People can wait for the same choice or deliberately start a different search.

  Rule: A matched game moves ratings only when everyone in it asked for a rated game

    Scenario: Two people who both asked for a rated game
      Given Alice, seeking a rated 5+0 game, is paired with Bob, seeking a rated game, after their first moves
      When Bob resigns the matched game
      Then Alice sees her blitz rating rise above 1500

    Scenario: A casual win stays in personal history and leaves the rating and leaderboard unchanged
      Given Alice, seeking a casual 5+0 game, is paired with Bob, seeking a casual game, after their first moves
      When Bob resigns the matched game
      Then Alice sees the result left her rating unchanged
      And Alice's blitz rating is still 1500
      When Alice opens their profile after playing
      Then Alice sees 1 finished game, 1 win and 0 draws on the profile
      And Alice sees a win in recent matched game activity
      And Alice sees no places on the matched game leaderboard
      When Alice chooses the rating board for that matched game
      And Alice chooses everyone on the rating leaderboard
      Then Alice sees no rated games towards a public place

  Rule: Only people seeking the same stakes can play together
    Waiting widens the rating range within each pool. A player can restart the search at the same clock with different stakes.

    Scenario: Two people at the same clock chose different stakes
      Given Alice seeks a rated game at 5+0
      And Bob seeks a casual game at 5+0
      When the search widens to the full rating range
      Then Alice and Bob are still waiting for other opponents
      And Alice sees a rated search
      And Bob sees a casual search

    Scenario: Both asked for a casual game
      Given Alice, seeking a casual 5+0 game, is paired with Bob, seeking a casual game, after their first moves
      Then both people see their matched game is casual

    Scenario: Both asked for a rated game
      Given Alice, seeking a rated 5+0 game, is paired with Bob, seeking a rated game, after their first moves
      Then both people see their matched game is rated

  Rule: A rematch keeps what was at stake
    No counter-example: a rematch never turns a casual game into a rated one.

    Scenario: A rematch of a casual game
      Given Alice, seeking a casual 5+0 game, is paired with Bob, seeking a casual game, after their first moves
      And Bob resigned the matched game and Alice won
      And Bob has offered Alice a rematch
      When Alice accepts the rematch
      Then both people see their matched game is casual

  Rule: Casual is suggested until a person has finished 3 matched games of the game

    Scenario: A person who has finished 2 matched games
      Given Alice has finished 2 matched games at blitz
      When Alice opens finding an opponent
      Then Alice sees a casual game suggested

    Scenario: A person who has finished 3 matched games
      Given Alice has finished 3 matched games at blitz
      When Alice opens finding an opponent
      Then Alice sees a rated game suggested

  Rule: A person's own choice stays until they change it
    No counter-example: a suggestion never replaces a choice.

    Scenario: A new person chooses a rated game
      Given Alice has finished 0 matched games at blitz
      And Alice has chosen a rated game
      When Alice comes back to finding an opponent
      Then Alice sees a rated game suggested
