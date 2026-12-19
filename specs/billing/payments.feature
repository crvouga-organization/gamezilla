@domain:billing @synthetic
Feature: Payments
  When people pay for Plus, the team wants real payments taken only in a
  production environment, so no other environment ever takes real money.

  Rule: Real payments are taken only in a production environment
    No counter-example: the team checks this from outside, and nothing a person does is refused.
    The team confirms that payments are enabled, a payment company accepts
    the live account settings and an unknown payment company is refused.
    These checks alone cannot prove that a payment unlocked Plus for the right person.
    For each supported way to pay, the team also verifies subscribing, renewal,
    cancellation, expiry, restoration and refund on two devices using
    approved test payments. A Plus member keeps unlimited daily matched
    games throughout paid access, including grace. A refund ends paid
    access at once. Returning to free access counts games already started
    today and preserves any unused ad rewards for that day.

    Scenario: People can pay for Plus in production
      Then the chosen Plus payment provider accepts the production account settings

    Scenario: Payments are real only in production
      Then payments in this environment are real exactly when it is a production environment

    Scenario: The app is ready to take payment notices
      Then the app is ready to take payment notices

  Rule: A person with a free account can choose an ad reward after using today's matched games
    No counter-example: the team checks readiness from outside, including refusals.
    On the web, Android and iOS the person chooses whether to open a separate
    player on the web. Opening it never starts a video automatically. The
    person can decline, return to the game, wait until midnight UTC or choose
    Plus when available. The player explains the three starts and their expiry
    before playback. Unavailable ads, declined consent, a skip or closing
    before completion do not change the allowance. A game already started
    continues even if the player or payment company is unavailable.

    Each offer belongs to one free account for the current UTC day. Neither
    guests nor Plus members receive offers. A person must be connected to
    request one. Simultaneous requests on two devices share the same offer.
    Only an authentic completion from the ad company for that offer can
    credit the account. The player receives no account identifier or private
    signing information. A repeated confirmation, a second completion of
    the same offer or reuse of a previous confirmation for another offer
    cannot add games. A confirmation arriving after midnight earns nothing.

    The separate player must open directly over a secure connection.
    Every approved seller must be listed on the player site and on the
    public site for web and mobile. Adding the ad reward must preserve
    existing web sellers. A missing or incomplete list fails readiness.
    The team checks the approved sellers, consent choices,
    privacy disclosures and eligibility for each store. On each platform
    they use approved test ads to check refusal, completion, return to play
    and the same balance on another device. Scheduled checks never play
    paid inventory or charge anyone. The team cannot verify a release without
    this evidence.

    Scenario: The rewarded ad player is ready in production
      Then the app is ready for ad rewards and refuses unsigned rewards and requests without an account
      And the separate ad player lists an approved seller and offers a choice to watch
