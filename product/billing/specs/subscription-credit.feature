@domain:billing
Feature: Subscription credit from changing billing intervals
  When a subscriber switches from the yearly option to the monthly option, they
  want the unused part of the yearly option kept as subscription credit, so a later
  renewal is paid from it before their card is charged.

  Background:
    Given Alice has subscribed to the offer
    And Alice's free trial has ended
    And Alice has switched the subscription to the yearly option in the billing portal

  Rule: Subscription credit from the yearly option pays a renewal before the card does

    Scenario: Switching from yearly to monthly keeps subscription credit
      When Alice switches the subscription to the monthly option in the billing portal
      Then Alice's subscription is active on the monthly option
      And Alice has subscription credit from the yearly option

    Scenario: A renewal subscription credit covers stays active when the card is declined
      Given Alice has subscription credit from the yearly option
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
