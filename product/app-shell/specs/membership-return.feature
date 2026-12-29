@domain:app-shell
Feature: Optional membership and free hosting
  People can host for free. Members can check which balance pays a renewal and when cancellation ends their benefits.

  Rule: The provider’s decision and the access shown to the member agree

    Scenario: Membership credit pays before an expired card
      When an annual member changes to monthly, their card expires and the renewal is due
      Then the unused membership credit pays for a new month and the membership stays active

    Scenario: Hosting stays free during an optional membership trial
      When Alice hosts two spaces for free and starts a seven-day membership trial from Settings
      Then Alice still sees both spaces on the same account

    Scenario: Cancellation keeps access through the period and grace
      When Alice cancels through the provider after her trial becomes a paid membership
      Then Alice keeps membership benefits until the paid period and its seven days of grace end, then returns to free access
