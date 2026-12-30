@domain:billing @synthetic
Feature: Payments
  When people pay for a subscription, the team wants real payments taken only in a
  production environment, so no other environment ever takes real money.

  Rule: Real payments are taken only in a production environment
    No counter-example: the team checks this from outside, and nothing a person does is refused.
    The team confirms that payments are enabled, a payment company accepts
    the live account settings and an unknown payment company is refused.
    These checks alone cannot prove that a payment activated a subscription for the right person.
    For each supported way to pay, the team also verifies subscribing, renewal,
    cancellation, expiry, restoration and refund on two devices using
    approved test payments. A subscriber keeps their offer benefits
    throughout subscription entitlement, including grace. A refund ends the subscription entitlement
    at once. Games, puzzles, hints and hosting remain free for everyone
    throughout these changes. Nobody needs to see an ad to play.

    Scenario: People can pay for a subscription in production
      Then the chosen subscription payment provider accepts the production account settings

    Scenario: Payments are real only in production
      Then payments in this environment are real exactly when it is a production environment

    Scenario: The app is ready to take payment notices
      Then the app is ready to take payment notices
