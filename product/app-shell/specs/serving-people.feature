@domain:app-shell @synthetic
Feature: Serving people
  When people use the app, they want it to answer them right now, so it
  needs everything in place and what people saved ready for the app as it is
  now.

  Rule: The app answers people, with everything it needs already in place
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: The app answers people
      Then the running app answers the team’s health check successfully

    Scenario: Everything the app needs to answer people is ready
      Then the app reports ready and confirms it can read from the store of saved records

    Scenario: What people saved is ready for the app as it is now
      Then the saved records need no further table changes for this edition

    Scenario: The app has every setting it needs
      The current rules give guests 20 rated puzzle starts and 10 matched
      game starts per UTC day. Free accounts get 15 matched games before ad rewards and unlimited
      puzzles. Plus members have no daily cap. Only Plus may host more than one space. Everyone may have just
      one unfinished matched game. Only a free account may subscribe when
      payments are offered. A live membership cannot be bought twice.
      Then the app receives every required setting and the current version of the permission rules

  Rule: What is the same for everyone comes from the website itself
    However many guests play alone, none of them has to ask the server for it.
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: Settings, chess puzzles and voice recordings are ready for anyone
      Then the website itself hands out the app's settings, chess puzzles and voice recordings

  Rule: The app brings up what people saved without keeping them waiting
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: The app brings up what people saved without keeping them waiting
      Then all three checks can read the store of saved records and at least one reaches it within 60 milliseconds

  Rule: The app finishes the work it does after answering people
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: The app finishes the work it does after answering people
      Then scheduled deliveries ran in the last three minutes and no more than one in four runs failed
      And at least one scheduled delivery finishes and all deliveries already due finish before the check ends
