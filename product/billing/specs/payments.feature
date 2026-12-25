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
    A free member can choose to watch an ad for three more matched games
    until midnight UTC, wait for the reset or choose Plus where available.
    No ad starts automatically. A skip, dismissal, missing consent or
    unavailable ad earns nothing. A game already started continues.
    Guests and Plus members never receive offers.

    An online request after the last available start creates one offer
    shared across devices for that account, day and number of games earned.
    Only one completion can credit an offer. A duplicate delivery, a reused
    transaction or a completion after midnight cannot add games.

    On Android and iOS, AdMob must sign the offer, transaction and reward
    of three games for a configured ad unit. The app never grants games
    from a device notification alone. The reward request shares an offer
    identifier with Google instead of the account identifier.
    Each store build uses its own app identifier and rewarded
    placement. Store builds must use approved identifiers. When Google
    requires a privacy choice, the person can revisit it in the app.
    After using the three games the person can earn another mobile reward.

    On the web, AdSense H5 Games must be approved and explicitly enabled.
    The device reports completion after viewing. Google does not sign
    this report. A person could imitate it, so only the first offer each
    day can be claimed on the web, by the signed-in owner alone. A mobile
    reward on that offer also closes it on the web. Web reports do not
    count as verified mobile deliveries in the service objective.

    The public site lists the AdSense publisher for web ads and both
    AdMob publishers for mobile ads. A missing seller fails readiness.
    Readiness requires distinct mobile placements, current verification
    keys from Google and an enabled web publisher. An unsigned mobile
    confirmation and an anonymous web claim must both be refused.
    The local setup guide shows the site, both app identifiers and the
    saved Google settings. It checks the public seller files and reward
    service every thirty seconds while open. The team can pause with
    public identifiers saved locally and continue one platform at a time.
    Before a change, the guide shows the old and new values and where
    each belongs. It requires confirmation, stops if saved values changed
    and checks each write. Repeating setup skips unchanged values.
    Saving settings never starts a release. Enabling web ads requires
    a matching public seller and confirmation of approval and testing.

    The team checks the approved sellers, consent choices,
    privacy disclosures and eligibility for each store. On each platform
    they use approved test ads to check refusal, completion, return to play
    and the same balance on another device. Scheduled checks never play
    paid inventory or charge anyone. The team cannot verify a release without
    this evidence.

    Scenario: The rewarded ad player is ready in production
      Then the app is ready for ad rewards and refuses unsigned mobile rewards and requests without an account
      And the public site lists the approved web and mobile ad sellers
