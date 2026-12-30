@domain:billing
Feature: An expired card
  When a subscriber's card expires, they want it treated like any other
  failed payment, so they keep subscription entitlement while it is put right: the
  subscription is delinquent until a working card pays, then active again.

  Rule: A renewal with an expired card stays delinquent until a new card pays

    Background:
      Given Alice has subscribed to the offer
      And Alice's free trial has ended
      And Alice's card has expired

    Scenario: A renewal on an expired card makes the subscription delinquent but still paid
      When Alice's billing period ends
      Then Alice's subscription is delinquent
      And Alice has a subscription entitlement

    Scenario: A new card after an expired one makes the subscription active again
      Given Alice's renewal on the expired card has failed
      When Alice pays with a new card in the billing portal
      Then Alice's subscription is active
      And Alice has a subscription entitlement
