@domain:friends
Feature: Reporting unwanted contact
  Alice wants to stop unwanted contact and tell the team what happened without sharing her report with Bob.

  Scenario: Reporting harassment ends contact and keeps the report private
    Given Alice and Bob are friends
    When Alice reports Bob for harassment and blocks him
    Then the team has Alice's harassment report about Bob
    And Alice's friends list does not show Bob
    And Bob's search for "alice" shows nobody within 15 seconds
    And neither Alice nor Bob has report evidence on their device
