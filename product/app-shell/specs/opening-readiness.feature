@domain:app-shell
Feature: Start using the app without waiting for an opening screen
  A person who knows where they want to go needs the app to be ready
  when they choose a place, including on a device they have used before.

  Rule: Settings is ready directly and returning takes under one second
    No counter-example: every opening must meet the promise for that device.

    Scenario: Settings is ready on the first visit
      When they open the app and choose Settings
      Then they can open Settings without seeing an opening screen

    Scenario: Settings is ready in under one second on a return visit
      Given the app has been opened on a fresh device
      When they open the app and choose Settings
      Then they can open Settings in under one second without seeing an opening screen

  Rule: Returning to any place in the app finishes opening it
    No counter-example: no place may leave a person waiting at the opening screen.

    Scenario: Each place finishes opening when revisited
      Given the app has been opened on a fresh device
      When they return to every place in the app
      Then no place leaves them at the opening screen
