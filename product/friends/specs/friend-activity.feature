@domain:friends
Feature: Recent play in the friends list
  Friends who play at different times want to see what each other has tried
  and ask to play together without opening each profile.

  Rule: A friend appears once, with their latest shared activity or their live space

    Background:
      Given Alice and Bob are friends
      And Bob has completed a lesson

    Scenario: A lesson leads to a game together
      Given Alice opens their friends list
      And Alice sees Bob's completed lesson in recent activity
      When Alice asks Bob to play from recent activity
      Then Alice is in the space
      And Bob's inbox shows that Alice asked them to play within 15 seconds

    Scenario: A friend can share activity without being asked to play
      Given Bob lets nobody ask them to play
      When Alice opens their friends list
      Then Alice sees Bob's completed lesson in recent activity
      And Alice cannot ask Bob to play from recent activity

    Scenario: A friend can hide activity
      Given Bob hides their activity
      When Alice opens their friends list
      Then Alice's friends list shows Bob
      And Alice sees no recent activity for Bob

    Scenario: A block removes the friend and their activity together
      Given Bob has blocked Alice
      When Alice opens their friends list
      Then Alice's friends list does not show Bob
      And Alice sees no recent activity for Bob
