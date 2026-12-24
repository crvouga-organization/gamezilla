@domain:db-indexes
Feature: Admit useful index candidates within configured limits
  When the workload is analyzed, the database operator wants justified bounded candidates,
  so small workloads and low-value candidates do not consume maintenance capacity.

  Rule: Online candidates meet the configured row threshold

    Scenario Outline: Admission has an exact ten-thousand-row boundary — <conditions>
      Given <conditions>
      When the reconciler plans
      Then the plan has <count> desired indexes
      And no write was attempted

      Examples:
        | conditions                                               | count |
        | the online table has 9999 rows and the minimum is 10000  | 0     |
        | the online table has 10000 rows and the minimum is 10000 | 1     |
        | the online table has 10001 rows and the minimum is 10000 | 1     |

  Rule: Online candidates meet the configured improvement threshold

    Scenario Outline: Admission has an exact threefold-improvement boundary — <conditions>
      Given <conditions>
      When the reconciler plans
      Then the plan has <count> desired indexes
      And no write was attempted

      Examples:
        | conditions                                                     | count |
        | a lookup would improve by a factor of 2.99 with a minimum of 3 | 0     |
        | a lookup would improve by a factor of 3 with a minimum of 3    | 1     |
        | a lookup would improve by a factor of 3.01 with a minimum of 3 | 1     |

  Rule: Duplicate statements do not multiply indexes
    No counter-example: distinct access paths are not duplicates.

    Scenario: Two declarations of one lookup require one index
      Given two statements look up notes by the same author
      When the reconciler plans
      Then the plan has 1 desired indexes
      And no write was attempted

  Rule: An access path already served by another index does not get its own index
    No counter-example: a lookup no index serves is admitted by the other rules.

    Scenario Outline: Served lookups share one index — <conditions>
      Given <conditions>
      When the reconciler plans
      Then the plan has <count> desired indexes
      And no write was attempted

      Examples:
        | conditions                                                | count |
        | two lookups constrain author and owner in opposite orders   | 1     |
        | one lookup uses the author and one uses both author and owner | 1     |
        | only live notes are looked up by primary key              | 0     |

  Rule: A table cannot exceed the configured candidate budget

    Scenario: One candidate is admitted while another is excluded
      Given notes are looked up by author and by owner with a limit of one index
      When the reconciler plans
      Then the plan has 1 desired indexes
      And the plan explains the exclusion as "over_budget"

    Scenario: A workload within the cap needs no budget exclusion
      Given notes need an author index and only the manually created title index exists
      When the reconciler plans
      Then the plan has 1 desired indexes
      And the plan has no exclusions

  Rule: Migration indexing admits required paths on an empty table

    Scenario: An empty table still receives its migration index
      Given a migration needs an author lookup on an empty notes table
      When the reconciler runs
      Then exactly one valid desired index exists

    Scenario: Online indexing excludes a table below its threshold
      Given the online table has 9999 rows and the minimum is 10000
      When the reconciler plans
      Then the plan explains the exclusion as "below_min_rows"

  Rule: No additional index is needed for an empty workload or a primary-key lookup
    No counter-example: additional non-primary access paths belong to the admission rules.

    Scenario Outline: Workloads without additional access paths produce no candidates — <conditions>
      Given <conditions>
      When the reconciler plans
      Then the plan has 0 desired indexes
      And no write was attempted

      Examples:
        | conditions                              |
        | no lookups are requested                |
        | notes are looked up only by primary key |
