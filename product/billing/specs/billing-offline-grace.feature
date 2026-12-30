@domain:billing
Feature: Subscription entitlement while offline
  When a subscriber loses their connection, even while a failed payment is
  still being put right, they want to keep subscription entitlement, so going offline
  never takes away what they paid for.

  Rule: Losing the connection keeps the subscription entitlement while grace lasts

    Scenario: A subscriber whose payment failed keeps the subscription entitlement while offline
      Given Alice has subscribed to the offer
      And Alice's payment has failed
      When Alice loses the connection
      Then Alice has a subscription entitlement
