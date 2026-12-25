@domain:app-shell
Feature: Recovering when the connection is interrupted
  A player wants a working app and a reliable way to tell the team about a problem when the connection is unreliable.

  Rule: A missing connection delays delivery or installation without claiming that either has succeeded

    Scenario: A bug report that cannot be sent yet still reaches the team
      When Alice sends a report about a frozen board while offline and reconnects without resubmitting
      Then the team receives the kept description exactly once

    Scenario: Opening offline and updating keep an app to return to
      When a first visit fails offline, the connection returns and a required update replaces the outdated app
      Then the player can reopen Spaces and reach Settings on the updated app
