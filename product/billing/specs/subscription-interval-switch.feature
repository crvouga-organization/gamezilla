@domain:billing
Feature: Change the billing interval
  When a subscriber switches from the monthly option to the yearly option after
  the free trial, they want the paid year to start right away, so they are on
  the billing interval they chose from that day.

  Rule: Changing the billing interval after the free trial starts the chosen billing period at once

    Background:
      Given Alice has subscribed to the offer

    Scenario: Switching to yearly after the trial starts a paid year right away
      Given Alice's free trial has ended
      When Alice switches the subscription to the yearly option in the billing portal
      Then Alice's subscription is active on the yearly option
      And Alice's renewal date moves later
