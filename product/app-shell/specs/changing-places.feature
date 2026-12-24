@domain:app-shell
Feature: Keep the right person and activity when changing places
  When moving between an account, a space and a game, a person wants to keep their identity and progress so they can continue playing.

  Rule: The person and the activity reflect the choices made on this device

    Scenario: Solve a first puzzle and deliberately move on
      When a guest solves a chess puzzle in a new space and chooses the next puzzle
      Then the guest can play a different unsolved puzzle

    Scenario: A guest starts multiplayer search
      When a guest looks for a five-minute chess opponent in a new space
      Then the guest is waiting for an opponent without signing in

    Scenario: Google sign-in preserves the profile
      When Alice signs back in with Google on a fresh device
      Then Alice sees the same profile name she chose on her first device

    Scenario: Signing out affects this device
      When Alice signs back in with Google and confirms signing out on the new device
      Then the new device has a guest profile and the original one is still signed in
