@domain:observatory
Feature: See whoever is online now
  When people are using the app, an authorized person
  wants to see who is online now and what each one is doing, so the team
  understands how the app is used.

  Rule: An authorized person sees whoever is online now, each with their activity

    Scenario: An authorized person sees a person online now and what they are doing
      Given Alice is authorized to view the User Observatory
      And Bob is looking for a multiplayer opponent for "chess"
      When Alice opens the User Observatory
      Then Alice sees Bob online now as a person looking for a multiplayer opponent for "chess"

    Scenario: A person without permission sees nobody online now
      Given Bob is not authorized to view the User Observatory
      And Carol is using the app now
      When Bob opens the User Observatory
      Then Bob is told that permission is required
      And Bob does not see Carol online now

  Rule: Only those online now are listed
    No counter-example: while someone uses the app with a connection, nothing removes them from the list, as the last scenario shows.

    Background:
      Given Alice has opened the User Observatory

    Scenario: A person who opens the app is listed
      When Bob opens the app
      Then Alice sees Bob online now within 30 seconds

    Scenario: A person who closes the app is no longer listed
      Given Bob is using the app now
      When Bob closes the app
      Then Alice does not see Bob online now within 30 seconds

    Scenario: A person who moves around the app stays listed
      Given Bob is using the app now
      When Bob opens Settings
      Then Alice sees Bob online now

  Rule: A guest is listed once what they do involves other people
    What a guest does alone stays on their device, so nobody can see it.

    Background:
      Given Alice has opened the User Observatory

    Scenario: A guest who plays alone is not listed
      When Bob plays alone as a guest for 5 minutes
      Then Alice sees nobody else online now

    Scenario: A guest who cannot search for people stays private
      Given Bob has played alone as a guest for 5 minutes
      When Bob searches for "carol"
      Then Bob is told search needs an account
      And Alice still sees nobody else online after 30 seconds

    Scenario: A guest whose space link is opened by another person is listed
      Given Bob has played alone as a guest for 5 minutes
      When Carol opens Bob's space link
      Then Alice sees Bob online now within 30 seconds
