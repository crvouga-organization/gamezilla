@domain:play
Feature: Rated puzzles online and offline
  Guests and account holders can keep playing without a daily limit by
  default. If a daily allowance is set, players can rely on the same count
  when their device loses its connection.

  Rule: Everyone can keep playing rated puzzles by default
    No counter-example: daily starts alone never block the next puzzle.

    Scenario Outline: Someone who <kind> and is past twenty puzzles in a day is never shown a limit
      Given Alice <kind>
      And Alice has played 25 puzzles today
      When Alice moves on to the next puzzle
      Then Alice has a puzzle on the board
      And Alice is not shown the puzzle limit

      Examples:
        | kind                   |
        | is a guest             |
        | is signed in           |
        | is a subscriber       |

  Rule: The daily puzzle limit counts a guest's puzzle starts online and offline and starts again each day

    Background:
      Given Alice plays with a daily puzzle limit of 20 rated puzzles for guests

    Scenario: A guest at the limit still gets no new puzzle while offline
      Given Alice is a guest who has finished today's last allowed puzzle
      And Alice is offline
      When Alice asks for another puzzle
      Then Alice is told no new puzzle can start because today's allowance is used within 15 seconds
      And Alice has no puzzle on the board

    Scenario: Puzzles a guest plays offline count toward the day's limit
      Given Alice is a guest who has played 19 puzzles today
      And Alice is offline
      And Alice has solved the twentieth puzzle of the day
      When Alice asks for another puzzle
      Then Alice is told no new puzzle can start because today's allowance is used within 15 seconds

    Scenario: A new day brings a guest a fresh allowance
      Given Alice is a guest who has been shown today's puzzle limit
      And the next day has begun
      When Alice goes back to the puzzles
      Then Alice has a puzzle on the board within 30 seconds
      And Alice is not shown the puzzle limit
      And Alice can read that 19 rated puzzles remain today

    @regression:allowance-stayed-used-up-after-midnight
    Scenario: The allowance on puzzles left open is full again when a new day begins
      Given Alice is a guest who has been shown today's puzzle limit
      When the next day begins
      Then Alice can read that 20 rated puzzles remain today
