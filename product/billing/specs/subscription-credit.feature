@domain:billing
Feature: Subscription credit from switching plans
  When a subscriber switches from the yearly plan to the monthly plan, they
  want the unused part of the yearly plan kept as subscription credit, so a later
  renewal is paid from it before their card is charged.

  Background:
    Given Alice has subscribed to the offer
    And Alice's free trial has ended
    And Alice has switched the subscription to the yearly plan in the billing portal

  Rule: Subscription credit from the yearly plan pays a renewal before the card does

    Scenario: Switching from yearly to monthly keeps subscription credit
      When Alice switches the subscription to the monthly plan in the billing portal
      Then Alice's subscription is active on the monthly plan
      And Alice has subscription credit from the yearly plan

    Scenario: A renewal subscription credit covers stays active when the card is declined
      Given Alice has subscription credit from the yearly plan
      And Alice's card has expired
      When Alice's billing period ends
      Then Alice's subscription is active
      And Alice is not told a payment failed

    Scenario: A renewal subscription credit does not cover is a failed payment
      Given Alice's subscription credit no longer covers a renewal
      And Alice's card has expired
      When Alice's billing period ends
      Then Alice's subscription is delinquent
      And Alice is told their payment failed
