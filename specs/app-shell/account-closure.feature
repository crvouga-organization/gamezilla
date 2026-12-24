@domain:app-shell
Feature: A member leaves with a copy of their data
  A member needs a readable copy before permanent deletion and an honest answer while their subscription is being stopped.

  Rule: Only the member requesting a copy receives the export and the deleted account cannot renew or reopen

    Scenario: Export, expiry and permanent account deletion
      When Alice exports her account and confirms permanent deletion while the payment provider is unavailable
      Then Alice has a complete export within one day, cancellation finishes when the provider returns and the app reopens for a guest
