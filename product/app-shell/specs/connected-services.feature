@domain:app-shell @synthetic
Feature: Outside services
  When a company the app relies on, such as Google for signing in or the
  company that takes payments for the subscription, stops letting the app use that
  outside service, the team wants to find out between releases, so people
  never run into it first.

  Rule: Every outside service the app relies on still lets the app use it
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: Every outside service the app relies on still lets the app use it
      Then every required service setting is present and has a value
      And the checks for each configured service still accept its settings
