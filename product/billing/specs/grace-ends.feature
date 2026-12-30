@domain:billing
Feature: When subscription entitlement runs out
  When a subscription ends or a subscriber goes offline, the person wants paid
  access to last exactly what they paid for plus the 7 days of grace, so
  nobody keeps it longer and nobody who paid loses it early, online or
  offline.

  Rule: A canceled subscription keeps the subscription entitlement for 7 days, and no longer

    Scenario: Six days after a canceled subscription ends, access is still paid
      Given Alice has subscribed to the offer
      And Alice has canceled the subscription in the billing portal
      And Alice's billing period has ended
      When 6 days pass
      Then Alice has a subscription entitlement

    Scenario: Eight days after a canceled subscription ends, access is free
      Given Alice has subscribed to the offer
      And Alice has canceled the subscription in the billing portal
      And Alice's billing period has ended
      When 8 days pass
      Then Alice has no subscription entitlement

  Rule: A subscriber offline keeps the subscription entitlement for 7 days

    Scenario: A subscriber offline for six days keeps the subscription entitlement
      Given Alice has subscribed to the offer
      And Alice is offline
      When 6 days pass
      Then Alice has a subscription entitlement

    Scenario: A subscriber offline for eight days falls back to no subscription entitlement
      Given Alice has subscribed to the offer
      And Alice is offline
      When 8 days pass
      Then Alice has no subscription entitlement

    Scenario: A subscriber back online after a long time away has a subscription entitlement again
      Given Alice has subscribed to the offer
      And Alice has been offline for 8 days
      When the connection comes back
      Then Alice has a subscription entitlement within 30 seconds

  Rule: Signing in again during grace keeps the subscription entitlement, and after grace it is free

    Scenario: Signing in again during grace keeps the subscription entitlement
      Given Alice has subscribed to the offer
      And Alice's free trial has ended
      And Alice has canceled the subscription in the billing portal
      When Alice's billing period has run out
      And Alice signs in with Google
      And Alice views the subscription offer
      Then Alice has a subscription entitlement

    Scenario: Signing in again after grace has no subscription entitlement
      Given Alice has subscribed to the offer
      And Alice's free trial has ended
      And Alice has canceled the subscription in the billing portal
      When Alice's billing period has run out
      And Alice signs in with Google
      And 8 days pass
      Then Alice has no subscription entitlement

  Rule: The last instant of seven days is included in grace
    Cancellation counts from the end of the paid period. A disconnected
    device counts from its last confirmation. A renewing subscription with
    no reply from the provider counts from the last verified period end.

    Scenario Outline: Access <moment> the seven-day deadline for <cause>
      Given the grace period is 7 days for <cause>
      When access is checked <moment> the seven-day deadline
      Then the subscription entitlement is <entitlement>

      Examples:
        | cause                            | moment                 | entitlement |
        | a canceled subscription            | one millisecond before | active      |
        | a canceled subscription            | exactly at             | active      |
        | a canceled subscription            | one millisecond after  | none        |
        | a disconnected device            | one millisecond before | active      |
        | a disconnected device            | exactly at             | active      |
        | a disconnected device            | one millisecond after  | none        |
        | an unreachable payment provider  | one millisecond before | active      |
        | an unreachable payment provider  | exactly at             | active      |
        | an unreachable payment provider  | one millisecond after  | none        |
