@domain:app-shell
Feature: Plus access follows the membership
  A member needs to know when hosting opens up, which balance pays a renewal and when cancellation removes access.

  Rule: The provider’s decision and the access shown to the member agree

    Scenario: Plus credit pays before an expired card
      When an annual member changes to monthly, their card expires and the renewal is due
      Then the unused Plus credit pays for a new month and the membership stays active

    Scenario: Plus unlocks another hosted space
      When Alice reaches her one-space limit and starts a seven-day Plus trial from that notice
      Then Alice can host two different spaces at once on the same account

    Scenario: Cancellation keeps access through the period and grace
      When Alice cancels through the provider after her trial converts to paid Plus
      Then Alice keeps Plus until the paid period and its seven days of grace end, then returns to free access
