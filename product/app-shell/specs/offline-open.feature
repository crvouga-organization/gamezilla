@domain:app-shell
Feature: Reopen and play without a connection
  Play starts on the device. A first web visit needs a connection.
  Once Games on this device says Ready to play in Settings, a new tab
  opens the saved app immediately, even if the network never answers.
  A person can leave before picking a game and still play it later.
  Clearing saved app data removes this copy and any unshared changes.

  Rule: A returning player can open Spaces before the connection returns
    The app prepares games after opening. An interrupted first download
    must not say it is ready. An interrupted update keeps the last complete
    copy. Updates download in the background. An open game keeps its
    release until all tabs using it close or a person chooses Update.
    Sign-in and shared information never come from the saved app.

    Scenario: A guest closes the app and comes back while still offline
      Given Alice has opened the app before
      And Alice is offline
      When Alice closes and reopens the app
      Then Alice sees the tabs
      And Alice is on Spaces

    Scenario: A guest can reach Settings after an offline reopening
      Given Alice has opened the app before
      And Alice is offline
      And Alice has closed and reopened the app
      When Alice opens Settings
      Then Alice is on Settings

  Rule: Settings remains available and returning online still opens Spaces

    Scenario: The app reopens after the connection returns
      Given Alice has opened the app before
      And Alice is offline
      When the connection comes back
      And Alice closes and reopens the app
      Then Alice sees the tabs
      And Alice is on Spaces

    Scenario: Settings open without a connection
      Given Alice has opened the app before
      And Alice is offline
      When Alice opens Settings
      Then Alice is on Settings

  Rule: Installation is a choice after games have been saved
    Settings offers installation only when the device supports it and the
    games are ready. Opening the app does not interrupt play with a prompt.

    Scenario: Alice chooses installation from Settings
      Given Alice's device offers her installation
      When Alice chooses installation after her games are saved
      Then Alice's device asks her once to confirm installation
      And the installation invitation is gone

    Scenario: Alice has already completed installation on her device
      Given Alice's device offers her installation
      When Alice completes installation from her device
      Then the installation invitation is gone
      And the app has not offered Alice installation

    Scenario: A connection is reported but opening does not need it
      Given the app has been saved for offline play
      When Alice reopens it while the network appears connected
      Then the saved opening is used without a network request
