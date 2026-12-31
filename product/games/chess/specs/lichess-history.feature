@domain:chess
Feature: Bring public Lichess games to Chess History
  Alice wants to study games from any public Lichess player on this device without claiming an account or changing anyone's results.

  Keep public game records on this device. Syncing an unverified Lichess player would need a decision on limits, how long to keep them and deletion.
  A game played here still belongs to account history. Copies brought from Lichess never change ratings, leaderboards, streaks or achievements.

  Scenario: Review a public game
    Given Lichess lists public games as "one game"
    When Alice brings in the public games
    Then Alice can review the copied game from e4 through Nf3
    And only a device copy of the Lichess game is saved

  Scenario: An unknown Lichess player
    Given Lichess lists public games as "unknown player"
    When Alice brings in the public games
    Then Alice sees the outcome "missing" with 0 copies

  Scenario: A private account
    Given Lichess lists public games as "private account"
    When Alice brings in the public games
    Then Alice sees the outcome "unavailable" with 0 copies

  Scenario: A closed account
    Given Lichess lists public games as "closed account"
    When Alice brings in the public games
    Then Alice sees the outcome "unavailable" with 0 copies

  Scenario: Lichess asks the device to wait
    Given Lichess lists public games as "rate limit"
    When Alice brings in the public games twice
    Then Alice sees the outcome "limited" with 0 copies
    And the device made one request and waits at least a minute

  Scenario: A connection breaks during the second game
    Given Lichess lists public games as "broken connection"
    When Alice brings in the public games
    Then Alice sees the outcome "interrupted" with 1 copy
    And Alice can review the copied game from e4 through Nf3

  Scenario: A variant the board cannot play
    Given Lichess lists public games as "a variant before a standard game"
    When Alice brings in the public games
    Then Alice sees one unsupported game skipped
    And Alice can review the copied game from e4 through Nf3

  Scenario: The same game arrives again
    Given Lichess lists public games as "one game"
    When Alice brings in the public games twice
    Then Alice sees one game already on this device and one saved copy
