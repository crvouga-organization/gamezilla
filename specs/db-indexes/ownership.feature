@domain:db-indexes
Feature: Preserve indexes outside automatic ownership
  When indexes are tuned, the database operator wants existing protections preserved,
  so tuning cannot remove a primary key, uniqueness rule, or an operator's index.

  Rule: Only ordinary owned indexes may be changed

    Scenario: An ordinary owned index can retire
      Given the retiring author index has had no scans since retirement began 31 days ago
      When the reconciler runs
      Then the owned index is absent

    Scenario Outline: Protected indexes survive even with an owned-looking name — <conditions>
      Given <conditions>
      When the reconciler runs
      Then every protected index is unchanged
      And no action targets a protected index

      Examples:
        | conditions                                                 |
        | the database operator created an ordinary and a unique index        |
        | a primary key has an automatic index name                  |
        | a unique index has an automatic index name                 |
        | an invalid unique index has an automatic index name        |
        | a unique index has the name proposed for an ordinary index |

  Rule: Planning cannot change indexes or retirement metadata
    No counter-example: analysis never authorizes a write.

    Scenario: A removal plan preserves the database snapshot
      Given the retiring author index has had no scans since retirement began 31 days ago
      When the reconciler plans
      Then the database snapshot is unchanged
      And no write was attempted
