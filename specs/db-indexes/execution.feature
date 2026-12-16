@domain:db-indexes
Feature: Resume interrupted index reconciliation
  When maintenance is interrupted, the database operator wants a fresh run to finish safely,
  so partial work never requires guessing which operations committed.

  Rule: An interrupted action stops its run and remains unfinished

    Scenario Outline: A crash is reported at each build outcome — <conditions>
      Given <conditions>
      When the reconciler runs
      Then the run reports unfinished work
      And the run does not report the interrupted action as completed

      Examples:
        | conditions                                   |
        | the run stops before building the author index |
        | the run stops after building the author index  |
        | the run stops with an invalid author index     |

    Scenario Outline: A fresh run converges from every interrupted build outcome — <conditions>
      Given <conditions>
      And an interrupted run has occurred
      When a fresh reconciler runs
      Then exactly one valid desired index exists
      And every protected index is unchanged

      Examples:
        | conditions                                   |
        | the run stops before building the author index |
        | the run stops after building the author index  |
        | the run stops with an invalid author index     |

  Rule: Deferral and failure remain visible instead of claiming completion

    Scenario: Lock contention defers a build
      Given the lock needed to build the author index is held elsewhere
      When the reconciler runs
      Then the run reports a deferred action with its reason
      And the owned index is absent

    Scenario: A rejected build reports its failure
      Given the database rejects the author index build
      When the reconciler runs
      Then the run reports a failed action with its reason
      And the owned index is absent

    Scenario: A successful build reports completion
      Given notes need an author index and only the manually created title index exists
      When the reconciler runs
      Then exactly one valid desired index exists
      And the run reports one completed action

  Rule: Reconciliation is idempotent after convergence
    No counter-example: a changed workload is a new reconciliation, not repetition.

    Scenario: Repeating a successful build performs no further writes
      Given notes need an author index and only the manually created title index exists
      And a successful run has occurred
      When a fresh reconciler runs
      Then exactly one valid desired index exists
      And no write was attempted
