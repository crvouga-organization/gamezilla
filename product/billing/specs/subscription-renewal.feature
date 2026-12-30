@domain:billing
Feature: Trial and renewal
  When a billing period ends, a subscriber wants their subscription to carry
  on by itself, so subscription entitlement is never interrupted: a free trial turns into
  an active subscription, and each renewal moves the renewal date later.

  Rule: A paid renewal keeps the subscription active and moves the renewal date later

    Background:
      Given Alice has subscribed to the offer

    Scenario: The trial becomes active at the period end
      When Alice's billing period ends
      Then Alice's subscription is active on the monthly option
      And Alice has a subscription entitlement

    Scenario: A monthly renewal moves the renewal date on and stays paid
      Given Alice's free trial has ended
      When Alice's billing period ends
      Then Alice's renewal date moves later
      And Alice has a subscription entitlement
