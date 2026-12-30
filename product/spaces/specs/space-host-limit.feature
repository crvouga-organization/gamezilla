@domain:spaces
Feature: How many spaces a person can host
  People can host several spaces at once. If a hosting limit is set, they
  can stop a space before starting another.

  Rule: Guests and accounts can host multiple spaces by default
    No counter-example: the number of open spaces alone never prevents hosting.

    Scenario Outline: A person who <kind> can host a second space
      Given Alice <kind>
      And Alice is hosting a space
      When Alice starts another space
      Then Alice is in the space
      And Alice is not shown a hosting limit
      And Alice hosts 2 spaces

      Examples:
        | kind             |
        | is a guest       |
        | is signed in     |
        | is a subscriber |

  Rule: A configured hosting limit counts open spaces

    Background:
      Given Alice has a hosting limit of 1 space

    Scenario: A host at the limit cannot start a second space
      Given Alice is hosting a space
      When Alice starts another space
      Then Alice is told their hosting limit is reached
      And Alice hosts 1 space

    Scenario: Stopping a space frees the place for a new one
      Given Alice is signed in
      And Alice has hosted a space and stopped it
      When Alice starts a space
      Then Alice is in the space
      And Alice is not shown a hosting limit
      And Alice hosts 1 space

  Rule: Subscription entitlement ending leaves existing spaces open and allows new ones
    No counter-example: subscription entitlement is not required for hosting.

    Scenario: A host keeps two spaces when subscription entitlement ends
      Given Alice is a subscriber
      And Alice is hosting 2 spaces
      And Alice's subscription entitlement has ended
      When Alice returns to their space
      Then Alice is in the space
      And Alice hosts 2 spaces

    Scenario: A host can create a third space after subscription entitlement ends
      Given Alice is a subscriber
      And Alice is hosting 2 spaces
      And Alice's subscription entitlement has ended
      When Alice starts another space
      Then Alice is in the space
      And Alice hosts 3 spaces

    Scenario: An offline host keeps using a space after subscription entitlement ends
      Given Alice is a subscriber
      And Alice is hosting 2 spaces
      And Alice's subscription entitlement has ended
      And Alice is offline
      When Alice returns to their space
      Then Alice is in the space

    Scenario: Someone still joins a retained space after its host's subscription entitlement ends
      Given Alice is a subscriber
      And Alice is hosting 2 spaces
      And Alice's subscription entitlement has ended
      When Bob joins the space from the link
      Then Bob is in the space
      And Alice sees 2 people in the space within 20 seconds
