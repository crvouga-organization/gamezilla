@domain:app-shell
Feature: Optional subscription and free hosting
  People can host for free. Members can check which balance pays a renewal and when cancellation ends their benefits.

  Rule: The provider’s decision and the access shown to the member agree

    Scenario: Subscription credit pays before an expired card
      When an annual member changes to monthly, their card expires and the renewal is due
      Then the unused subscription credit pays for a new month and the subscription stays active

    Scenario: Hosting stays free during an optional subscription trial
      When Alice hosts two spaces for free and starts a seven-day subscription trial from Settings
      Then Alice still sees both spaces on the same account

    Scenario: Cancellation keeps access through the period and grace
      When Alice cancels through the provider after her trial becomes a paid subscription
      Then Alice keeps offer benefits until the paid period and its seven days of grace end, then loses the subscription entitlement
