@domain:billing
Feature: What the subscription offer includes
  When a person looks at the subscription offer, they want to see what a subscription costs
  and where their own subscription stands, so they can decide what to do next
  without asking the team.

  Rule: When new subscriptions are offered, someone without a live subscription sees both prices and any free trial they can use

    Everyone can play and host the same games without ads. Subscribing
    helps keep them free. People can try a dinosaur in Billing without
    changing their profile, the price or their trial.
    During access, Billing links to Edit profile to name, customize and
    save a dinosaur. Sharing the dinosaur and showing a badge are separate choices.
    When new subscriptions are unavailable, current subscribers can still manage
    their subscription, cancel it or restore the subscription entitlement through their provider.
    In the native app, Alice can restore her subscription entitlement without starting checkout.
    If the store finds none, Alice is asked to check the store account used to pay.
    Only payments confirmed for Alice's account are marked complete with the store.
    Alice sees "Purchases restored" only when the store found at least one
    payment and every payment was completed.
    If one of two payments is restored, Alice is told that some were restored
    and can try again for the other. If none can be confirmed or the store cannot
    be reached, Alice is told the restore failed and can try again.

    Scenario: A signed-in person without a subscription sees both prices and a 7-day free trial
      Given Alice is signed in with Google
      When Alice views the subscription offer
      Then Alice sees the monthly option at $7.00 a month
      And Alice sees the yearly option at $60.00 a year, $5.00 a month, saving 29%
      And Alice is offered a 7-day free trial
      And Alice sees that play is free without ads and the subscription adds a customizable dinosaur and an optional badge

    @regression:billing-promises-second-free-trial
    Scenario: A person whose subscription ended is told what subscribing again costs from the first day
      Given Alice has subscribed to the offer
      And Alice's subscription has been canceled immediately
      When Alice views the subscription offer
      Then Alice is offered to subscribe
      And Alice is told subscribing costs $7.00 a month from the first day
      And Alice is not offered a free trial

  Rule: While a subscription is trialing, the subscription offer shows the day its free trial ends
    No counter-example: nothing a person does hides the day their own free trial ends.

    Scenario: A person on a free trial sees the day their free trial ends and the days left in the free trial
      Given Alice has subscribed to the offer
      And Alice has 5 days left in the free trial
      When Alice views the subscription offer
      Then Alice sees their free trial ends in 5 days
      And Alice sees the day their free trial ends

  Rule: A subscriber sees the selected billing interval marked as their current billing interval, and only that one

    Background:
      Given Alice has subscribed to the offer

    Scenario: A subscriber on the monthly option sees it marked as their current billing interval
      When Alice views the subscription offer
      Then Alice sees the monthly option marked as their current billing interval
      And Alice sees the yearly option not marked as their current billing interval

    Scenario: A subscriber on the yearly option sees it marked as their current billing interval
      Given Alice has switched the subscription to the yearly option in the billing portal
      When Alice views the subscription offer
      Then Alice sees the yearly option marked as their current billing interval
      And Alice sees the monthly option not marked as their current billing interval

  Rule: A subscriber whose payment failed is told so and offered to pay with a new card

    Background:
      Given Alice has subscribed to the offer

    Scenario: A subscriber whose payment failed is told so on the subscription offer
      Given Alice's payment has failed
      When Alice views the subscription offer
      Then Alice is told their payment failed
      And Alice is offered to pay with a new card

    Scenario: A subscriber whose payments go through is not told a payment failed
      When Alice views the subscription offer
      Then Alice is not told a payment failed
      And Alice is not offered to pay with a new card

  Rule: The subscription offer tells a subscriber whose subscription will not renew the last day of their subscription entitlement, grace included

    Background:
      Given Alice has subscribed to the offer

    @regression:billing-access-date-omits-grace
    Scenario: A subscriber who canceled sees their subscription entitlement lasts 7 days past the period end
      Given Alice has canceled the subscription in the billing portal
      When Alice views the subscription offer
      Then Alice sees their subscription entitlement lasts until 7 days after the period end

    Scenario: A subscriber whose payment failed sees their subscription entitlement lasts 7 days past the period end
      Given Alice's payment has failed
      When Alice views the subscription offer
      Then Alice sees their subscription entitlement lasts until 7 days after the period end

    Scenario: A subscriber whose subscription ended sees the last day of their subscription entitlement
      Given Alice has canceled the subscription in the billing portal
      And Alice's billing period has ended
      When Alice views the subscription offer
      Then Alice sees their subscription entitlement lasts until 7 days after the period end
      And Alice has a subscription entitlement

    Scenario: A subscriber whose subscription renews is not told a last day of the subscription entitlement
      When Alice views the subscription offer
      Then Alice is not told a last day of the subscription entitlement
