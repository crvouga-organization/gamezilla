@domain:play
Feature: Report an opponent after a matched game
  When a person thinks their opponent had help from a computer, they want to tell the team, so that somebody looks at the matched game and nobody is judged by a report alone.

  Rule: Once a matched game has a result, each person in it can report their opponent, which only adds the matched game to the team's review list

    Scenario: A report reaches the team and changes nothing for the person reported
      Given Bob has resigned the matched game after their first moves
      When Alice reports Bob for unfair play
      Then Alice is told her report was sent
      And the team's review list has Bob, reported by Alice for this matched game
      And Bob sees the same finished matched game as before the report
      And neither Alice nor Bob has an unfair play report on their device

    Scenario: An aborted matched game offers no report
      Given Alice's 5+0 matched game with Bob was aborted
      When Alice opens finding an opponent
      Then Alice cannot report Bob for unfair play

  Rule: Each person can send ten unfair play reports in a day

    Scenario: The eleventh report of a day is refused
      Given Bob has resigned the matched game after their first moves
      And Alice has sent ten unfair play reports today
      When Alice reports Bob for unfair play
      Then Alice is told she has sent every report she can send today
      And the team's review list does not have Bob
