@domain:app-shell
Feature: Play starts on the device
  A guest with the app installed can choose and finish a game before
  the first connection. Sharing becomes available when connected.

  Rule: Play opens directly from a game's menu

    Scenario: Opening a shared Sokoban board
      Given Alice has started a space as a connected guest
      When Alice chooses Solve with friends in Sokoban
      Then Alice can play on the shared puzzle board

  Rule: Solo choices stay in place as the connection changes

    Scenario: Losing the connection keeps the same choices
      Given Alice has started a space as a connected guest
      And Alice remembers her solo shortcuts
      When Alice loses the connection
      Then Alice sees the same solo shortcuts in the same order

    Scenario: Connecting for the first time keeps the same choices
      Given Alice starts her first space before ever connecting
      And Alice remembers her solo shortcuts
      When the connection comes back
      Then Alice sees the same solo shortcuts in the same order

  Rule: What a guest does alone stays on the device
    The server hears of a guest when something they do involves other people
    or another device. Playing alone never does.

    Scenario: Opening the app, starting a space and playing a bot sends nothing
      Given Alice has started a space as a connected guest
      When Alice starts Chess from the bot shortcut and plays e4
      Then the bot answers e4 legally and gives Alice the turn
      And nothing about Alice has left her device

    Scenario: Coming back to a game sends nothing
      Given Alice has started a space as a connected guest
      And Alice has played e4 and received a legal bot reply
      When Alice closes and reopens the app
      Then Alice has exactly the same two moves and the turn
      And nothing about Alice has left her device

  Rule: A guest can play before connecting for the first time

    Background:
      Given Alice starts her first space before ever connecting

    Scenario: A bot can play a whole turn without help
      When Alice starts Chess from the bot shortcut and plays e4
      Then the bot answers e4 legally and gives Alice the turn
      And Alice can play without a connection warning
      And Alice's device is still disconnected

    Scenario: Reopening keeps both moves and the turn
      Given Alice has played e4 and received a legal bot reply
      When Alice closes and reopens the app
      Then Alice has exactly the same two moves and the turn
      And Alice can play without a connection warning
      And Alice's device is still disconnected

    Scenario: Connecting preserves both moves without playing either twice
      Given Alice has played e4 and received a legal bot reply
      And Alice has closed and reopened the app
      When the connection comes back
      Then Alice has exactly the same two moves and the turn

    Scenario: The first Sokoban move survives closing the app
      When Alice opens Warehouse basics from the Sokoban shortcut and steps right
      And Alice closes and reopens the app
      Then Alice is on the same attempt with one move and no pushes
      And Alice's device is still disconnected

    Scenario: A guest can finish a puzzle and keep playing after reopening
      Given Alice has saved one step in Warehouse basics and reopened the app
      When Alice pushes the crate right onto the goal
      Then Alice can advance to the second puzzle
      And Alice's device is still disconnected

    Scenario: Connecting alone sends nothing away from the device
      Given Alice has saved one step in Warehouse basics and reopened the app
      When the connection comes back
      Then nothing about Alice has left her device
      And Alice is on the same attempt with one move and no pushes

    Scenario: Taking the link to the space shares the move already saved on the device
      Given Alice has saved one step in Warehouse basics and reopened the app
      And the connection has come back
      When Alice takes the link to her space
      Then Alice's saved step is shared once
      And Alice is on the same attempt with one move and no pushes

    Scenario Outline: A guest can open a starter puzzle they have never seen
      When Alice chooses the first puzzle from "<pack>"
      Then Alice can play "<puzzle>" from that pack
      And Alice's device is still disconnected

      Examples:
        | pack             | puzzle        |
        | Crossroads       | The courtyard |
        | Three-rack relay | Leave a hook  |
