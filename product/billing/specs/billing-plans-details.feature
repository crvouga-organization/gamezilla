@domain:billing
Feature: What the billing plans tell a person
  When a person looks at the billing plans, they want to see what a subscription costs
  and where their own subscription stands, so they can decide what to do next
  without asking the team.

  Rule: When new subscriptions are offered, someone without a live subscription sees both prices and any free trial they can use

    The subscription is called Supporter by default. It adds an optional profile
    badge and exclusive themes for the person and the spaces they host.
    When new subscriptions are unavailable, current subscribers can still manage
    their subscription, cancel it or restore paid access through their provider.

    Scenario: A signed-in person without a subscription sees both prices and a 7-day free trial
      Given Alice is signed in with Google
      When Alice views the billing plans
      Then Alice sees the monthly plan at $7.00 a month
      And Alice sees the yearly plan at $60.00 a year, $5.00 a month, saving 29%
      And Alice is offered a 7-day free trial
      And Alice sees that play is free without ads and the subscription adds an optional profile badge and exclusive themes

    @regression:billing-promises-second-free-trial
    Scenario: A person whose subscription ended is told what subscribing again costs from the first day
      Given Alice has subscribed to the offer
      And Alice's subscription has been canceled immediately
      When Alice views the billing plans
      Then Alice is offered to subscribe
      And Alice is told subscribing costs $7.00 a month from the first day
      And Alice is not offered a free trial

  Rule: While a subscription is trialing, the billing plans show the day its free trial ends
    No counter-example: nothing a person does hides the day their own free trial ends.

    Scenario: A person on a free trial sees the day their free trial ends and the days left in the free trial
      Given Alice has subscribed to the offer
      And Alice has 5 days left in the free trial
      When Alice views the billing plans
      Then Alice sees their free trial ends in 5 days
      And Alice sees the day their free trial ends

  Rule: A subscriber sees the plan they are on marked as their current plan, and only that one

    Background:
      Given Alice has subscribed to the offer

    Scenario: A subscriber on the monthly plan sees it marked as their current plan
      When Alice views the billing plans
      Then Alice sees the monthly plan marked as their current plan
      And Alice sees the yearly plan not marked as their current plan

    Scenario: A subscriber on the yearly plan sees it marked as their current plan
      Given Alice has switched the subscription to the yearly plan in the billing portal
      When Alice views the billing plans
      Then Alice sees the yearly plan marked as their current plan
      And Alice sees the monthly plan not marked as their current plan

  Rule: A subscriber whose payment failed is told so and offered to pay with a new card

    Background:
      Given Alice has subscribed to the offer

    Scenario: A subscriber whose payment failed is told so on the billing plans
      Given Alice's payment has failed
      When Alice views the billing plans
      Then Alice is told their payment failed
      And Alice is offered to pay with a new card

    Scenario: A subscriber whose payments go through is not told a payment failed
      When Alice views the billing plans
      Then Alice is not told a payment failed
      And Alice is not offered to pay with a new card

  Rule: The billing plans tell a subscriber whose subscription will not renew the last day of their paid access, grace included

    Background:
      Given Alice has subscribed to the offer

    @regression:billing-access-date-omits-grace
    Scenario: A subscriber who canceled sees their paid access lasts 7 days past the period end
      Given Alice has canceled the subscription in the billing portal
      When Alice views the billing plans
      Then Alice sees their paid access lasts until 7 days after the period end

    Scenario: A subscriber whose payment failed sees their paid access lasts 7 days past the period end
      Given Alice's payment has failed
      When Alice views the billing plans
      Then Alice sees their paid access lasts until 7 days after the period end

    Scenario: A subscriber whose subscription ended sees the last day of their paid access
      Given Alice has canceled the subscription in the billing portal
      And Alice's billing period has ended
      When Alice views the billing plans
      Then Alice sees their paid access lasts until 7 days after the period end
      And Alice has paid access

    Scenario: A subscriber whose subscription renews is not told a last day of paid access
      When Alice views the billing plans
      Then Alice is not told a last day of paid access
