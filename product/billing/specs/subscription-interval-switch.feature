@domain:billing
Feature: Switch billing plans
  When a subscriber switches from the monthly plan to the yearly plan after
  the free trial, they want the paid year to start right away, so they are on
  the billing plan they chose from that day.

  Rule: Switching billing plans after the free trial starts the chosen billing period at once

    Background:
      Given Alice has subscribed to the offer

    Scenario: Switching to yearly after the trial starts a paid year right away
      Given Alice's free trial has ended
      When Alice switches the subscription to the yearly plan in the billing portal
      Then Alice's subscription is active on the yearly plan
      And Alice's renewal date moves later
