@domain:billing
Feature: Subscribe to an offer or manage a subscription
  When a person looks at the subscription offer, they want to be offered the next
  sensible step, so they never pay twice. Someone who can subscribe sees an
  invitation to subscribe. Existing subscribers can manage their
  subscription even when new sales are paused. Leaving checkout without
  paying changes nothing.

  Rule: The subscription offer shows the actions the person can take

    Scenario: A subscriber is offered to manage their subscription, not to subscribe again
      Given Alice has subscribed to the offer
      When Alice views the subscription offer
      Then Alice is offered to manage their subscription
      And Alice is not offered to subscribe

    Scenario: Closing checkout without payment grants no subscription entitlement
      Given Alice is signed in with Google
      When Alice leaves checkout without paying
      Then Alice has no subscription entitlement
      And Alice is offered to subscribe

    Scenario: Subscribing on one device grants a subscription entitlement on the other
      Given Alice is signed in with Google
      And Alice is also signed in on another device
      When Alice subscribes to the offer
      Then Alice's other device has a subscription entitlement within 30 seconds

    Scenario: Subscribing needs a connection and says so
      Given Alice is signed in with Google
      And Alice is offline
      When Alice views the subscription offer
      Then Alice is told subscribing needs a connection

  Rule: Back from paying at checkout, the subscription offer says the payment is still being confirmed until the subscription shows, and never offer to subscribe again meanwhile

    @regression:billing-checkout-return-shows-no-subscription
    Scenario: A person back from checkout before the payment is confirmed is told it is still being confirmed
      Given Alice is signed in with Google
      And the payment provider is slow to confirm payments
      When Alice subscribes to the offer
      Then Alice is told their payment is still being confirmed
      And Alice is not offered to subscribe

    Scenario: A person whose payment is still not confirmed minutes later is told to check again before paying again
      Given the payment provider is slow to confirm payments
      And Alice has subscribed to the offer
      When 5 minutes pass
      Then Alice is told to check again before paying again

    @regression:billing-checkout-reopen-forgets-pending-payment
    Scenario: Reopening the app while a payment is being confirmed never offers another subscription
      Given the payment provider is slow to confirm payments
      And Alice has subscribed to the offer
      When Alice closes and reopens the app
      Then Alice is told their payment is still being confirmed
      And Alice is not offered to subscribe

    @regression:billing-checkout-reopen-elsewhere-forgets-pending-payment
    Scenario: Leaving the subscription offer before reopening the app still says the payment is being confirmed
      Given the payment provider is slow to confirm payments
      And Alice has subscribed to the offer
      And Alice has left the subscription offer
      When Alice closes and reopens the app
      And Alice views the subscription offer
      Then Alice is told their payment is still being confirmed
      And Alice is not offered to subscribe

    Scenario: Once the payment is confirmed, a person back from checkout has a subscription entitlement
      Given the payment provider is slow to confirm payments
      And Alice has subscribed to the offer
      When the payment provider confirms Alice's payment
      Then Alice has a subscription entitlement within 60 seconds
      And Alice is not told their payment is still being confirmed

    Scenario: Leaving checkout without paying is never told a payment is being confirmed
      Given Alice is signed in with Google
      When Alice leaves checkout without paying
      Then Alice is not told their payment is still being confirmed
      And Alice is offered to subscribe
