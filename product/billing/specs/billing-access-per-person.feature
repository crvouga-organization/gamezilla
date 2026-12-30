@domain:billing
Feature: Subscription entitlement belongs to one person
  When someone else uses a subscriber's device, as a guest or signed in with
  their own account, the subscriber wants their subscription to stay theirs,
  so subscription entitlement goes only to the person who paid for it.

  Rule: Subscription entitlement follows the person signed in, across their devices

    Scenario: A guest is asked to sign in before subscribing
      Given Bob is a guest
      When Bob views the subscription offer
      Then Bob has no subscription entitlement
      And Bob is asked to sign in before subscribing

    @regression:browser-sign-out-success-blocks-sign-in
    Scenario: Alice's subscription does not carry over to Bob on her device
      Given Alice has subscribed to the offer
      And Alice has signed out
      When Bob signs in with Google on Alice's device
      Then Bob has no subscription entitlement on Alice's device
