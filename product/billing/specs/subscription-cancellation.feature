@domain:billing
Feature: Cancel and subscribe again
  When a subscriber no longer wants to subscribe, they want to choose when their
  subscription ends and to come back whenever they like, so canceling never
  costs them what they already paid for: a canceled subscription ends at the
  period end and keeps the subscription entitlement through grace, canceling immediately
  ends the subscription at once, and a person whose subscription ended can subscribe again right
  away.

  Rule: Canceling ends the subscription at the chosen time and allows subscribing again

    Background:
      Given Alice has subscribed to the offer

    Scenario: A canceled subscription ends at the period end
      Given Alice has canceled the subscription in the billing portal
      When Alice's billing period ends
      Then Alice's subscription has ended

    Scenario: An ended subscription keeps the subscription entitlement through grace
      Given Alice has canceled the subscription in the billing portal
      And Alice's free trial has ended
      When Alice views the subscription offer
      Then Alice has a subscription entitlement

    Scenario: A subscription canceled immediately ends right away
      When Alice's subscription is canceled immediately
      Then Alice's subscription has ended

    Scenario: A person whose subscription ended can subscribe again
      Given Alice's subscription has been canceled immediately
      When Alice subscribes to the offer
      Then Alice's subscription is active on the monthly option
      And Alice has a subscription entitlement
