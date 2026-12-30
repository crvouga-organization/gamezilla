@domain:billing
Feature: Failed payments
  When a subscriber's payment fails, they want to keep subscription entitlement while it
  is put right, so a card problem never cuts them off at once: the subscription
  is delinquent within grace, a recovered payment makes it active again, and
  the subscription ends only once the payment provider gives up on the
  payment.

  Rule: A failed payment keeps the subscription entitlement within grace until the payment provider gives up

    Background:
      Given Alice has subscribed to the offer

    Scenario: A failed payment is delinquent but stays paid inside grace
      When Alice's payment fails
      Then Alice's subscription is delinquent
      And Alice has a subscription entitlement

    Scenario: A recovered payment makes the subscription active again
      Given Alice's payment has failed
      When Alice's payment recovers
      Then Alice's subscription is active
      And Alice has a subscription entitlement

    Scenario: A payment the payment provider gives up on ends the subscription
      Given Alice's payment has failed
      When the payment provider gives up on Alice's payment
      Then Alice's subscription has ended
