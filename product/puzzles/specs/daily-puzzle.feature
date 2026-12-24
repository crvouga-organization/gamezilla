@domain:puzzles
Feature: Play the daily puzzle
  When Bob opens a game offering puzzles, he wants one puzzle a day that everybody shares, so he has a reason to return and a result to compare with other people.

  Rule: Everybody gets the same daily puzzle on the same UTC day
    No counter-example: the daily puzzle follows the UTC date alone, never the person, the device or the packs it holds.

    Scenario: Two people get the same daily puzzle
      Given a game offers daily puzzles
      When Alice and Bob open today's daily puzzle
      Then Alice and Bob have the same daily puzzle

    Scenario: The next UTC day brings another daily puzzle
      Given Bob has solved today's daily puzzle
      When the next UTC day begins
      Then Bob has a different daily puzzle to solve

  Rule: The first finished try is the day's result

    Scenario: A solved daily puzzle gives the day a result
      Given a game offers daily puzzles
      When Bob solves today's daily puzzle
      Then Bob's result for the day is 3 stars

    Scenario: Practice does not change the day's result
      Given Bob has solved today's daily puzzle using a hint
      When Bob solves today's daily puzzle again
      Then Bob's result for the day is 2 stars

  Rule: Daily puzzles solved on their own day count toward days in a row

    Scenario: Solving on the next day adds a day
      Given Bob has solved the daily puzzle 2 days in a row
      When Bob solves the next day's daily puzzle
      Then Bob has 3 days in a row

    Scenario: A daily puzzle of any game keeps the days going
      Given Bob has solved the daily puzzle 2 days in a row
      When Bob solves the next day's daily puzzle of another game
      Then Bob has 3 days in a row

    Scenario: An earlier day's puzzle can be played but does not count
      Given Bob has not solved yesterday's daily puzzle
      When Bob solves yesterday's daily puzzle
      Then Bob's result for yesterday is kept
      And Bob has 0 days in a row

    Scenario: A missed day starts the count again and keeps the best
      Given Bob has solved the daily puzzle 3 days in a row
      And Bob has missed a day
      When Bob solves today's daily puzzle
      Then Bob has 1 day in a row
      And Bob's best is 3 days in a row

  Rule: A daily puzzle started on its day may be finished within an hour of midnight UTC

    Scenario: Finishing just after midnight UTC keeps the day
      Given Bob has started today's daily puzzle
      When Bob solves it 59 minutes after midnight UTC
      Then Bob has 1 day in a row

    Scenario: Finishing later than that does not count for the day
      Given Bob has started today's daily puzzle
      When Bob solves it 61 minutes after midnight UTC
      Then Bob has 0 days in a row

  Rule: Days in a row belong to the person, not to a device
    No counter-example: a device without a connection adds its days when it reconnects.

    Scenario: A day solved on the phone counts on the tablet
      Given Bob has solved today's daily puzzle on his phone
      When Bob opens the app on his tablet
      Then Bob's tablet shows 1 day in a row
