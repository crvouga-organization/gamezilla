@domain:chess
Feature: Keep the same chess controls on another device
  Alice wants to play fast games with familiar controls wherever she signs in.

  Rule: Premoves and each highlight can be turned off independently

    Scenario: Turning off premoves and hints keeps the last move visible
      Given Alice is signed in
      And Alice opens chess settings
      When Alice turns off premoves and legal moves
      And Alice's account opens on another device
      Then Alice's other device shows only the last move enabled among the three chess controls

    Scenario: Turning off the last move keeps premoves and hints
      Given Alice is signed in
      And Alice opens chess settings
      When Alice turns off the last move highlight
      And Alice's account opens on another device
      Then Alice's other device shows only the last move disabled among the three chess controls

  Rule: The master sound switch follows the account

    Scenario: Muting sounds on one device silences another
      Given Alice is signed in
      And Alice has turned sounds off
      When Alice's account opens on another device
      Then Alice's other device has sounds muted

    Scenario: Restoring sounds before switching devices
      Given Alice is signed in
      And Alice has turned sounds off
      And Alice has turned sounds on
      When Alice's account opens on another device
      Then Alice's other device has sounds enabled
