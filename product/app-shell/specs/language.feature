@domain:app-shell
Feature: Read Settings in a familiar language
  A player can choose a language they understand before they change how the app connects.

  Rule: Settings and Connection status use the same choice

    Scenario: Read about offline play in Polish
      Given Alice has opened Settings
      When Alice chooses Polish in Settings
      Then Alice sees the connection link in Polish
      When Alice opens Connection in Settings
      Then Alice sees what works offline in Polish

    Scenario: Return to the device language
      Given Alice has opened Settings
      When Alice chooses Arabic in Settings
      Then Alice sees the connection link in Arabic
      When Alice chooses the device language in Settings
      Then Alice sees the connection link in English on their English device

  Rule: The language choice belongs to the player

    Scenario: Open Settings on a second device after saving a choice
      Given Alice is signed in on her phone and laptop
      And Alice has opened Settings
      When Alice chooses Polish in Settings
      Then Alice sees the connection link in Polish
      When Alice opens Settings on her laptop
      Then Alice sees the connection link in Polish on her laptop
