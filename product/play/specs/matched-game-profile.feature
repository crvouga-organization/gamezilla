@domain:play
Feature: See finished games on a profile
  When people return to their profile, they want to see how their games with other people went and how they and their opponents have done in matched games.

  Rule: Activity and totals include every finished game with other people. The leaderboard counts only rated matches.

    The five most recently started games appear first. Standings initially show wins across all rated games, with a shared place for ties. After rated matches in two different games, people can choose either game to see its standings. Anyone who may see the profile's results can see the names in the standings.

    @regression:profile-match-labels-crash
    Scenario: A finished rated match appears in the winner's activity, totals and leaderboard
      Given Alice, seeking a rated 5+0 game, is paired with Bob, seeking a rated game, after their first moves
      And Bob resigned the matched game and Alice won
      When Alice opens their profile after playing
      Then Alice sees 1 finished game, 1 win and 0 draws on the profile
      And Alice sees a win in recent matched game activity
      And Alice sees Alice in place 1 with 1 win on the matched game leaderboard
      And Alice sees Bob in place 2 with 0 wins on the matched game leaderboard
      And Alice sees no choice of game on the matched game leaderboard

    Scenario: An aborted matched game leaves both the activity and leaderboard empty
      Given Alice's 5+0 matched game with Bob was aborted after her first move
      When Alice opens their profile after playing
      Then Alice sees 0 finished games, 0 wins and 0 draws on the profile
      And Alice sees no recent matched game activity
      And Alice sees no places on the matched game leaderboard
