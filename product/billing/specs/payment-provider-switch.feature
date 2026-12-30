@domain:billing
Feature: Switch payment provider
  When the team switches payment provider, a subscriber wants their
  subscription to carry on where it started, and a person subscribing wants to
  start at the payment provider the team chose, so nobody loses subscription entitlement,
  pays twice, or has to look for their billing portal.

  Rule: A live subscription stays at the payment provider it started at

    Scenario: A subscriber keeps their subscription when the team switches payment provider
      Given Alice has subscribed to the offer
      When the team switches payment provider
      Then Alice has a subscription entitlement
      And Alice is not offered to subscribe
      And Alice's billing portal is the first payment provider's

  Rule: The first payment provider keeps serving its subscribers after the switch

    Scenario: A renewal at the first payment provider keeps the subscription going
      Given Alice has subscribed to the offer
      And the team has switched payment provider
      When Alice's billing period ends
      Then Alice's subscription is active
      And Alice has a subscription entitlement

    Scenario: Canceling immediately at the first payment provider ends the subscription
      Given Alice has subscribed to the offer
      And the team has switched payment provider
      When Alice's subscription is canceled immediately
      Then Alice's subscription has ended

    @regression:billing-provider-switch-leaves-old-checkout-payable
    Scenario: A payment the first payment provider has not confirmed yet is not taken again after the switch
      Given Alice has paid at checkout and the payment provider has not yet confirmed it
      And the team has switched payment provider
      When Alice tries to subscribe to the offer again
      Then Alice has a subscription entitlement
      And Alice's billing portal is the first payment provider's

  Rule: New subscriptions start at the payment provider the team chose

    Scenario: Subscribing after the switch starts at the second payment provider
      Given Alice is signed in with Google
      And the team has switched payment provider
      When Alice subscribes to the offer
      Then Alice has a subscription entitlement
      And Alice's subscription is trialing
      And Alice's billing portal is the second payment provider's

    Scenario: A person whose subscription ended subscribes again at the second payment provider
      Given Alice has subscribed to the offer
      And Alice's subscription has been canceled immediately
      And the team has switched payment provider
      When Alice subscribes to the offer
      Then Alice's subscription is active
      And Alice's billing portal is the second payment provider's

    Scenario: After switching back, subscribing again starts at the first payment provider
      Given Alice's subscriptions have ended at both payment providers
      And the team has switched back to the first payment provider
      When Alice subscribes to the offer
      Then Alice's subscription is active
      And Alice's billing portal is the first payment provider's
