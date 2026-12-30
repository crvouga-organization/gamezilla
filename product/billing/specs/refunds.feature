@domain:billing
Feature: Refunds
  When a subscriber is refunded, they want a refund that ends the subscription
  with the money back, so subscription entitlement goes at once, with no grace, and they
  can subscribe again later.

  Background:
    Given Alice has subscribed to the offer
    And Alice's free trial has ended

  Rule: A refund ends the subscription at once, and the person can subscribe again
    No counter-example: a refund is the payment coming back, not a request the product can turn down.

    Scenario: A refund ends the subscription at once
      When Alice's payment is refunded
      Then Alice's subscription has ended

    Scenario: A refund takes subscription entitlement away at once
      When Alice's payment is refunded
      Then Alice has no subscription entitlement

    Scenario: A refunded person can subscribe again
      Given Alice's payment has been refunded
      When Alice subscribes to the offer
      Then Alice has a subscription entitlement
