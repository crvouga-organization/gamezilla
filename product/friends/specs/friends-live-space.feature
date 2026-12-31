@domain:friends
Feature: Friends in an open space
  When a friend is in an open space, a person wants their friends list to
  show that friend as live and take them into the space, so they can join
  them without asking where.

  Rule: The friends list shows open spaces a friend is in and stops showing them when they stop

    Background:
      Given Alice and Bob are friends

    Scenario: A friend in an open space shows as live
      Given Bob is viewing their friends list with Alice in it
      When Alice starts a space
      And Alice takes the link to the space
      Then Bob's friends list shows Alice as live within 15 seconds

    @regression:friend-in-another-space-not-shown-as-live
    Scenario: A friend who joins someone else's space shows as live
      Given Bob is viewing their friends list with Alice in it
      And Carol is hosting a space
      When Alice joins the space from the link
      Then Bob's friends list shows Alice as live within 15 seconds

    Scenario: A friend joins a live friend's space from their friends list
      Given Alice is hosting a space
      When Bob joins Alice's space from their friends list
      Then Bob is in the space

    Scenario: A friend's live mark goes when their space stops
      Given Alice is hosting a space
      And Bob's friends list shows Alice as live
      When Alice stops the space
      Then Bob's friends list stops showing Alice as live within 15 seconds

    Scenario: A friend's live mark goes when they leave someone else's space
      Given Carol is hosting a space that Alice joined from the link
      And Bob's friends list shows Alice as live
      When Alice leaves the space
      Then Bob's friends list stops showing Alice as live within 15 seconds
