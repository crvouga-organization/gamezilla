@domain:app-shell
Feature: Manage accounts, devices and spaces
  People need to control who has access to their account and their space while keeping their personal settings.

  Rule: Access changes apply at the chosen scope and a refused name can be corrected

    Scenario: Signing out everywhere clears this device's current identity
      When Alice checks her two devices and signs out everywhere
      Then this device shows a guest profile and neither device can use the account

    Scenario: A refused profile edit can be corrected
      When Alice corrects a taken profile name from bob to alice_club
      Then her profile shows alice_club and Bob keeps his name

    Scenario: Device preferences survive closing the app
      When Alice turns off sounds and reopens the app to check its version
      Then the same account is signed in, sounds stay off and About shows the installed version

    Scenario: Host, share, rename and stop a space
      When a host copies a new space link, corrects a refused name to Friday puzzles and stops the space
      Then the link was for that space and the host is back in the lobby
