@domain:billing
Feature: Manage a subscription in the billing portal
  When a subscriber wants to change their subscription, they want to do it
  themselves in the billing portal, so each change reaches their devices
  with nobody else involved.

  Rule: Changes in the billing portal keep the subscription on the billing plan the person chose

    Background:
      Given Alice has subscribed to the offer

    Scenario: Canceling in the billing portal keeps paid access until the period end
      When Alice cancels the subscription in the billing portal
      Then Alice's subscription is set to end at the period end
      And Alice has paid access

    Scenario: Renewing in the portal after canceling keeps the trial going
      Given Alice has canceled the subscription in the billing portal
      When Alice renews the subscription in the billing portal
      Then Alice's subscription is no longer set to end at the period end
      And Alice's subscription is trialing

    Scenario: Switching to yearly in the portal during the trial keeps the trial
      When Alice switches the subscription to the yearly plan in the billing portal
      Then Alice's subscription is on the yearly plan
      And Alice's subscription is trialing
