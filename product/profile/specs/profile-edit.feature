@domain:profile
Feature: Edit a profile
  When a person wants to be recognized, they want to choose their own
  username and avatar, so their profile shows what they saved.

  Rule: Saving changes a profile and leaving without saving keeps the saved profile

    Scenario: A guest changes their username
      Given Alice is a guest
      When Alice renames themselves to @knight_rider
      Then Alice's profile shows @knight_rider

    Scenario: A signed-in person changes their username
      Given Alice signs in for the first time without choosing a username
      When Alice renames themselves to @alice_w
      Then Alice's profile shows @alice_w

    Scenario: A guest starts with a neutral dinosaur
      Given Alice is a guest
      Then Alice has the default dinosaur

    Scenario: Trying a look and leaving it unsaved keeps the default dinosaur
      Given Alice is signed in
      When Alice discards a new dinosaur look
      Then Alice has the default dinosaur

  Rule: A person can change their avatar directly from their profile

    Scenario: Closing the avatar shortcut returns to the profile
      Given Alice is a guest
      When Alice opens the avatar shortcut on their profile
      And Alice closes the avatar editor without a change
      Then Alice returns to Profile after closing the avatar editor

  Rule: A preview stays private until the person chooses to share it

    Scenario: A guest can preview every dinosaur without changing their profile
      Given Alice is a guest
      When Alice previews a triceratops in Dinosaur studio
      Then Alice sees a triceratops preview
      And Alice's profile still has the default dinosaur and no badge

    Scenario: A member's saved choices follow them to another device
      Given Alice is signed in
      And Alice starts a subscription to customize their profile
      When Alice previews a triceratops in Dinosaur studio
      And Alice shares the triceratops and turns on their profile badge
      And Alice's account opens on another device
      Then Alice's other device shows the triceratops and their profile badge
