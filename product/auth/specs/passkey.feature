@domain:auth
Feature: Sign in with a passkey
  When a person wants an account without an email address, an outside account
  or anything to remember, they want their own device to let them in, so
  nobody but them, and no other company, stands between them and their account.

  Rule: A passkey gets into the one account it was made for

    Scenario: A passkey starts an account
      Given Alice has no account yet
      When Alice creates an account with a passkey
      Then Alice is signed into a new account
      And Alice is told a recovery code

    Scenario: Alice's passkey gets into the same account on another device
      Given Alice has created an account with a passkey
      When Alice signs in with their passkey on a second device
      Then Alice's second device is signed into the same account

    Scenario: Bob's passkey never gets into Alice's account
      Given Alice has created an account with a passkey
      And Bob has created an account with a passkey
      And Bob has signed out
      When Bob signs in with their passkey
      Then Bob is signed into their own account

    Scenario: A device without a passkey gets nobody in
      Given Alice has created an account with a passkey
      When Eve tries to sign in with a passkey
      Then Eve is signed out

  Rule: An account has one passkey, and only a person who is signed in connects it

    Scenario: Alice connects a passkey to an account they already have
      Given Alice is signed in with their Google account
      When Alice connects a passkey
      Then Alice's sign-in methods are Google and a passkey
      And Alice is told a recovery code

    Scenario: A second passkey is refused and the first one still works
      Given Alice has created an account with a passkey
      When Alice tries to connect a second passkey
      Then Alice is told the account already has a passkey
      And Alice can still sign in with their passkey

    Scenario: A passkey that was removed gets nobody in
      Given Alice is signed in with their Google account
      And Alice has connected a passkey
      And Alice has removed the passkey from their account
      And Alice has signed out
      When Alice tries to sign in with their passkey
      Then Alice is told no account belongs to the passkey
      And Alice is signed out

  Rule: A recovery code gets a person back in once, with a new passkey

    Background:
      Given Alice has created an account with a passkey

    Scenario: Alice lost every device that kept their passkey
      When Alice uses their recovery code on a second device
      Then Alice's second device is signed into the same account
      And Alice's second device is told a new recovery code

    Scenario: A recovery code that was used gets nobody in again
      Given Alice has used their recovery code on a second device
      When Eve uses Alice's first recovery code
      Then Eve is told the recovery code does not work
      And Eve is signed out

    Scenario: Alice replaces a recovery code that somebody may have seen
      Given Alice has replaced their recovery code
      When Eve uses Alice's first recovery code
      Then Eve is told the recovery code does not work
      And Eve is signed out

  Rule: Using a recovery code shuts out whoever has the lost device

    Background:
      Given Alice has created an account with a passkey
      And Bob has created an account with a passkey
      When Alice uses their recovery code on a second device

    Scenario: The lost device is signed out and its passkey no longer works
      Then Alice is signed out
      And the passkey on Alice's lost device gets nobody in

    Scenario: Other accounts stay signed in
      Then Bob is still signed into their own account
