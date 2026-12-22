@domain:db-indexes
Feature: Retire only indexes that remain unused
  When a workload changes, the database operator wants obsolete indexes removed cautiously,
  so a temporary workload change cannot discard an index still in use.

  Rule: Retirement requires the complete configured window

    Scenario: A newly obsolete index remains while its window begins
      Given an owned index is no longer needed and has no retirement date
      When the reconciler runs
      Then the owned index is present
      And the retirement window starts now

    Scenario Outline: The thirty-day window has an exact boundary — <days> days
      Given the retiring author index has had no scans since retirement began
      And the retirement age is <days> days
      When the reconciler runs
      Then the owned index is <presence>

      Examples:
        | days | presence |
        | 0    | present  |
        | 29   | present  |
        | 30   | absent   |
        | 31   | absent   |

  Rule: Observed use restarts retirement rather than permitting removal

    Scenario: New use at an expired window keeps the index
      Given the retiring author index has had one new scan in 31 days
      When the reconciler runs
      Then the owned index is present
      And the retirement window starts now

    Scenario: A reset usage counter cannot authorize removal
      Given the scan count at retirement was 5 and is now 0
      When the reconciler runs
      Then the owned index is present
      And no removal was attempted

    Scenario: Missing usage evidence cannot authorize removal from a nonzero baseline
      Given the scan count at retirement was 5 and is now unavailable
      When the reconciler runs
      Then the owned index is present
      And no removal was attempted

  Rule: A redundant index is removed without waiting for its window

    Scenario: An index led by the primary key is removed while it is still scanned
      Given an obsolete index led by the primary key is still scanned
      When the reconciler runs
      Then the owned index is absent

    Scenario: An obsolete index repeats an operator index
      Given a scanned obsolete index repeats an operator index
      When the reconciler runs
      Then the owned index is absent
      And every protected index is unchanged

    Scenario: The wider of two obsolete indexes takes over the use of the narrower one
      Given a scanned obsolete index is a prefix of an expired wider index
      When the reconciler runs
      Then the owned index is the only owned index
      And the retirement window starts now

    Scenario: An obsolete index that no other index covers waits for its window
      Given an owned index is no longer needed and has no retirement date
      When the reconciler runs
      Then the owned index is present
      And no removal was attempted

  Rule: Use does not extend retirement beside a kept index that the obsolete index starts with

    Scenario Outline: A scanned wider index is removed at the thirty-day boundary — <days> days
      Given a scanned obsolete index extends an operator index
      And the retirement age is <days> days
      When the reconciler runs
      Then the owned index is <presence>

      Examples:
        | days | presence |
        | 29   | present  |
        | 30   | absent   |

  Rule: A desired index stops retiring

    Scenario: Reintroducing a lookup clears its retirement
      Given a retiring author index is needed again
      When the reconciler runs
      Then the owned index is present
      And the owned index is not retiring

    Scenario: An obsolete index does not clear its retirement
      Given the retiring author index has had no scans since retirement began
      And the retirement age is 29 days
      When the reconciler runs
      Then the owned index is present
      And the owned index is retiring
