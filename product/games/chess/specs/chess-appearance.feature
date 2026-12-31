@domain:chess
Feature: Choose a chessboard before playing
  When Alice chooses how to see the pieces and squares, Alice wants to try
  them together and keep that view when playing on another device.

  Rule: The board preview shows both choices together

    Scenario: Changing pieces keeps the chosen square colors
      Given Alice is signed in
      And Alice opens chess settings
      When Alice chooses the Orchard board and high contrast pieces
      Then Alice sees high contrast pieces on Orchard squares in the preview

    Scenario: Reset restores both original choices
      Given Alice is signed in
      And Alice opens chess settings
      When Alice chooses the Orchard board and high contrast pieces
      And Alice resets chess settings
      Then Alice sees carved pieces on Maple squares in the preview

  Rule: The choices follow the signed-in player
    No counter-example: a saved board belongs to the player on every device.

    Scenario: A second device shows the same pieces and squares
      Given Alice is signed in
      And Alice opens chess settings
      When Alice chooses the Orchard board and high contrast pieces
      And Alice's account opens on another device
      Then Alice's other device shows high contrast pieces on Orchard squares in chess settings
