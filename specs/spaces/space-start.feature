@domain:spaces
Feature: Start a space
  When a person starts a space, they want it in their lobby straight away, so
  they can return to it whenever they step out.

  Rule: Starting a space makes the person its host and lists it in their lobby
    No counter-example: an accepted creation always makes the person its host; the hosting limit refuses a creation that is not allowed.

    Scenario: Starting a space lists it in the host's lobby
      Given Alice is signed in
      When Alice starts a space
      Then Alice's lobby lists Alice's space

  Rule: Strangers find a new space only after its host lets anyone find it
    A new space is for the people who get its link. Friends of the host still
    see it, because they see where their friends play.

    Scenario: A new space is not shown to a stranger looking for spaces
      Given Alice is hosting a space
      When Bob looks for spaces to discover
      Then Bob is not shown Alice's space to discover

    Scenario: A stranger with the link can still join a space that is not listed
      Given Alice is hosting a space
      When Bob opens Alice's space link
      Then Bob is offered to join

    Scenario: The host lets anyone find the space
      Given Alice is hosting a space
      When Alice lets anyone find the space
      And Bob looks for spaces to discover
      Then Bob is shown Alice's space to discover within 20 seconds

    Scenario: The host stops letting anyone find the space
      Given Alice is hosting a space
      And Alice has let anyone find the space
      When Alice stops letting anyone find the space
      And Bob looks for spaces to discover
      Then Bob is not shown Alice's space to discover
