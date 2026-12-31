@domain:chess
Feature: Bring public Lichess games to Chess History
  Alice wants to study games from any public username on this device without claiming an account or changing anyone's results.

  Keep public PGNs on this device. Syncing an unverified username would need a decision on quotas, retention and deletion.
  A game played here still belongs to account history. Imported copies never change ratings, leaderboards, streaks or achievements.

  Scenario: Replay a public game
    Given a public Lichess export with "one game"
    When Alice imports the public games
    Then Alice can review the imported game from e4 through Nf3
    And only a device copy of the Lichess game is saved

  Scenario: An unknown username
    Given a public Lichess export with "unknown username"
    When Alice imports the public games
    Then Alice sees the import outcome "missing" with 0 copies

  Scenario: A private account
    Given a public Lichess export with "private account"
    When Alice imports the public games
    Then Alice sees the import outcome "unavailable" with 0 copies

  Scenario: A closed account
    Given a public Lichess export with "closed account"
    When Alice imports the public games
    Then Alice sees the import outcome "unavailable" with 0 copies

  Scenario: Lichess asks the device to wait
    Given a public Lichess export with "rate limit"
    When Alice imports the public games twice
    Then Alice sees the import outcome "limited" with 0 copies
    And the device made one request and waits at least a minute

  Scenario: A connection breaks during the second game
    Given a public Lichess export with "broken connection"
    When Alice imports the public games
    Then Alice sees the import outcome "interrupted" with 1 copy
    And Alice can review the imported game from e4 through Nf3

  Scenario: A variant the board cannot play
    Given a public Lichess export with "a variant before a standard game"
    When Alice imports the public games
    Then Alice sees one unsupported game skipped
    And Alice can review the imported game from e4 through Nf3

  Scenario: The same game arrives again
    Given a public Lichess export with "one game"
    When Alice imports the public games twice
    Then Alice sees one previously imported game and one saved copy
