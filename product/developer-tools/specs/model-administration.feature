@domain:developer-tools
Feature: Administration with visible results
  Administrators need to confirm that a live view follows the right person and that catalogue changes reach the team.

  Rule: A change must have a visible outcome in the selected environment

    Scenario: The User Observatory shows who is online
      When an administrator watches Bob open his account
      Then the live view followed Bob to his sign-in methods

    Scenario: The team can recover when adding puzzles fails
      When an administrator retries a saved chess catalogue after an incomplete file interrupts the first addition
      Then the team sees why the addition failed and the retry reports three puzzles added and two broken
