@domain:billing
Feature: Subscribe to the offer
  When a signed-in person decides to pay for the subscription, they want subscription entitlement as
  soon as checkout succeeds, so they can use their benefits right away, starting with a
  monthly free trial.

  Rule: A signed-in person without a live subscription can subscribe to the offer

    Scenario: A signed-in person starts with no subscription entitlement
      Given Alice is signed in with Google
      When Alice views the subscription offer
      Then Alice has no subscription entitlement

    Scenario: Subscribing grants a subscription entitlement with a monthly trial
      Given Alice is signed in with Google
      When Alice subscribes to the offer
      Then Alice has a subscription entitlement
      And Alice's subscription is trialing on the monthly option

  Rule: A person is charged for one subscription however often they subscribe

    @regression:billing-checkout-left-still-payable
    Scenario: Subscribing after leaving checkout continues the same checkout
      Given Alice is signed in with Google
      And Alice has left checkout without paying
      When Alice subscribes to the offer
      Then Alice has a subscription entitlement
      And Alice's earlier checkout can no longer take a payment

    @regression:billing-second-checkout-before-webhook
    Scenario: Subscribing again before the payment is confirmed takes no second payment
      Given Alice has paid at checkout and the payment provider has not yet confirmed it
      When Alice tries to subscribe to the offer again
      Then Alice is charged for only one subscription
