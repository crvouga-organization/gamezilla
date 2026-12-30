@domain:spaces
Feature: Share the host's space theme
  Friends can recognize their space while choosing a game. Everyone can
  preview the themes without changing what other people see.

  Rule: The host needs both control of the space and access to the theme

    Scenario: A guest sees a theme chosen by the host
      Given Alice hosts a space with theme access and Bob has joined
      And Bob prefers reduced motion in the space
      When Alice applies Twilight to the space
      Then Alice and Bob see Twilight on the space home
      And Bob keeps his own accessibility settings

    Scenario: Previewing a theme leaves the space alone
      Given Alice hosts a space without theme access and Bob has joined
      When Alice previews Aurora in the space settings
      Then Alice sees Aurora in the preview
      And the space keeps its default theme

    Scenario: A guest with theme access cannot change someone else's space
      Given Alice hosts a space with theme access and Bob has joined
      And Bob can apply themes to spaces he hosts
      When Bob tries to apply Aurora to Alice's space
      Then the space theme change is refused
      And the space keeps its default theme

    Scenario: A change from a former controlling device is refused
      Given Alice hosts a space with theme access and Bob has joined
      And Alice has taken control on her phone
      When Alice's tablet sends its earlier change to Twilight
      Then the space theme change is refused
      And the space keeps its default theme

  Rule: A saved theme is shown only while its host still has access

    Background:
      Given Alice hosts a space with theme access and Bob has joined
      And Alice has applied Twilight to the space

    Scenario: The host's access ends during a visit
      When Alice's access to space themes ends
      Then Alice and Bob see the default theme
      And the space stays open
      And Alice's choice of Twilight is saved

    Scenario: A new host does not inherit the previous host's theme
      Given Bob can apply themes to spaces he hosts
      When Bob takes over as host of the space
      Then everyone sees the default theme

    Scenario: The host can clear the saved choice after access ends
      Given Alice's access to space themes has ended
      When Alice resets the space theme to Default
      And Alice gets access to space themes again
      Then everyone sees the default theme
