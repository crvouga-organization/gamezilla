@domain:journeys @synthetic
Feature: Signing in to a new account, subscribing and managing the subscription
  When a person creates a new account and chooses to subscribe, they want
  checkout to activate their subscription and the billing portal to let them
  cancel it, so subscribing works from end to end without interruption.

  Rule: A newly signed-in account can subscribe at checkout and cancel in the billing portal
    No counter-example: a newly created account has no subscription and may start the free trial and manage it in the billing portal.

    Scenario: A new account subscribes through checkout and cancels in the billing portal
      Given a person is signed in on a fresh device
      When they look at the subscription offer
      And they subscribe with a payment card at checkout
      Then their subscription is active in the free trial
      When they cancel the subscription in the billing portal
      Then the subscription is set to end at the period end
