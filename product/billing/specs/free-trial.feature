@domain:billing
Feature: The seven-day free trial
  When a person subscribes to Plus, they want to know when their free trial
  becomes a paid renewal, so they know when their membership is charged.

  Rule: The free trial lasts seven days
    No counter-example: time passing brings the free trial to its period end; a person cannot extend it by going offline.

    Background:
      Given Alice has subscribed to Plus

    Scenario: Six days after subscribing the membership is trialing
      When 6 days pass
      Then Alice's membership is trialing on the monthly plan
      And Alice has paid access

    Scenario: Seven days after subscribing the membership is active
      When 7 days pass
      Then Alice's membership is active on the monthly plan
      And Alice has paid access

  Rule: Each person has one free trial, so a person who subscribes again is charged from the first day

    Scenario: A person who canceled with days left in the free trial does not get them back
      Given Alice has subscribed to Plus
      And Alice has 5 days left in the free trial
      And Alice's membership has been canceled immediately
      When Alice subscribes to Plus
      Then Alice's membership is active on the monthly plan
      And Alice has paid access

    Scenario: Leaving checkout without paying does not use up the free trial
      Given Alice is signed in with Google
      And Alice has left checkout without paying
      When Alice subscribes to Plus
      Then Alice's membership is trialing on the monthly plan
