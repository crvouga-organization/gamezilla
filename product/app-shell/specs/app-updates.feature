@domain:app-shell
Feature: An app too old for the product
  When a person's version of the app is too old for the product, they want
  to be asked to update the app rather than shown errors, so they can carry on
  with nothing they did lost.

  Rule: An outdated app asks for an update and keeps what people saved

    Scenario: A person on an outdated app is asked to update the app
      Given Alice is signed in
      And Alice's app became outdated while Alice was offline
      When the connection comes back
      Then Alice is asked to update the app within 15 seconds

    Scenario: A guest playing alone on an outdated app is left to play
      Given Alice's app became outdated while Alice was offline
      When the connection comes back
      Then Alice is not asked to update the app

    Scenario: A guest on an outdated app is asked to update it when they look for people
      Given Alice's app became outdated while Alice was offline
      And the connection has come back
      When Alice looks for people
      Then Alice is asked to update the app within 15 seconds

    Scenario: What was done on an outdated app is still there after updating
      Given Alice is signed in
      And Alice's username is @alice_before
      And Alice's app is older than the product accepts
      When Alice updates the app
      Then Alice's profile shows @alice_before
