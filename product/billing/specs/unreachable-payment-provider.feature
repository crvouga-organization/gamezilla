@domain:billing
Feature: Subscription entitlement while the payment provider cannot be reached
  When the payment provider cannot be reached, a subscriber wants to keep
  what they paid for and the team wants nobody to subscribe without paying,
  so a short time out of reach never takes subscription entitlement away and a long one
  never gives it away.

  Rule: Subscription entitlement lasts 7 days past the period end while the payment provider cannot be reached

    Scenario: Six days past the period end without reaching the payment provider, access is still paid
      Given Alice has subscribed to the offer
      And Alice's billing period has run out while the payment provider cannot be reached
      When 6 days pass
      Then Alice has a subscription entitlement
      And Alice is told their subscription could not be confirmed yet

    Scenario: Eight days past the period end without reaching the payment provider, access is free but the subscription is kept
      Given Alice has subscribed to the offer
      And Alice's billing period has run out while the payment provider cannot be reached
      When 8 days pass
      Then Alice has no subscription entitlement
      And Alice is not offered to subscribe

  Rule: Subscription entitlement comes back as soon as the payment provider can be reached again
    No counter-example: while it still cannot be reached, the first rule applies.

    Scenario: A subscriber whose subscription entitlement stopped has it again once the payment provider can be reached
      Given Alice's subscription entitlement has stopped after 8 days past the period end without reaching the payment provider
      And the payment provider can be reached again
      When Alice views the subscription offer
      Then Alice has a subscription entitlement within 30 seconds

  Rule: A payment the payment provider never confirmed gives no subscription entitlement while it cannot be reached
    No counter-example: a confirmed payment grants a subscription entitlement, as in subscribing.

    Scenario: An unconfirmed payment stays without a subscription entitlement while the payment provider cannot be reached
      Given Alice has paid at checkout and the payment provider has not yet confirmed it
      And the payment provider cannot be reached
      When 8 days pass
      Then Alice has no subscription entitlement
