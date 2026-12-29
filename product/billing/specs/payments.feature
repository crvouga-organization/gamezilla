@domain:billing @synthetic
Feature: Payments
  When people pay for membership, the team wants real payments taken only in a
  production environment, so no other environment ever takes real money.

  Rule: Real payments are taken only in a production environment
    No counter-example: the team checks this from outside, and nothing a person does is refused.
    The team confirms that payments are enabled, a payment company accepts
    the live account settings and an unknown payment company is refused.
    These checks alone cannot prove that a payment activated membership for the right person.
    For each supported way to pay, the team also verifies subscribing, renewal,
    cancellation, expiry, restoration and refund on two devices using
    approved test payments. A member keeps their membership benefits
    throughout paid access, including grace. A refund ends paid access
    at once. Games, puzzles, hints and hosting remain free for everyone
    throughout these changes. Nobody needs to see an ad to play.

    Scenario: People can pay for membership in production
      Then the chosen membership payment provider accepts the production account settings

    Scenario: Payments are real only in production
      Then payments in this environment are real exactly when it is a production environment

    Scenario: The app is ready to take payment notices
      Then the app is ready to take payment notices
