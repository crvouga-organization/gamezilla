@domain:app-shell @synthetic
Feature: Finding out what happened
  When someone runs into trouble, the team wants to find out what happened,
  so they can put it right.

  Rule: The app leaves a trail the team can follow
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: The app leaves a trail of what it does for people
      Then after the app answers a new request the team can find that same request in the trail

    Scenario: The team can follow the trail of what the app did for someone
      Then the team can read recent errors and follow a new request by its record number

  Rule: The trail is kept up to date
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: The trail is up to date
      Then the team can find an app record from this environment from the last five minutes

  Rule: Each record in the trail says which environment it came from
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: Every record in the trail comes from an environment of the app
      Then every record in the trail comes from an environment of the app

  Rule: The trail says whose request it was
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: A request that needs an account says whose it was
      Then at least one request needing an account was answered and every such answer names its account

  Rule: The team hears how the app felt on people's devices and what it did for them in the background
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: The team hears how the app felt on people's devices
      Then the team has heard within the last day how the app felt on people's devices

    Scenario: The team hears what the app did for people in the background
      Then the team has heard within the last day what the app did for people in the background
