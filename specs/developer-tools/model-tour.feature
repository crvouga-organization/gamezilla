@domain:developer-tools
Feature: Following one account across the product
  An investigator needs to trace Alice’s activity from sign-in through play and support without losing her account.

  Rule: Administrative and testing work must allow Alice to return to her own Spaces

    Scenario: Explore the whole product
      When Alice connects Apple, downloads her data, starts a trial, makes a friend, practices a puzzle and plays a bot and a person before reporting a bug
      Then after reconnecting and the team checking the catalogue, test tools and live activity, Alice returns to Spaces signed in to the same account
