@domain:observatory
Feature: Watch someone live
  When someone is using the app, an authorized person wants to watch them
  live to understand activity. Only their place and activity in the app are shared.
  Private details stay hidden.

  Rule: An authorized person can watch live anyone online now

    Scenario: An authorized person watches a person live
      Given Alice is authorized to watch someone live
      And Bob is using the app now
      When Alice watches Bob live
      Then Alice sees Bob's place in the app within 5 seconds

    Scenario: Watching a person live follows them around the app
      Given Alice is watching Bob live
      When Bob opens Settings
      Then Alice sees Bob's place in the app is Settings within 5 seconds

    Scenario: An update keeps the last known place until a new report arrives
      Given Alice is watching Bob live
      When Alice requests an update after 5 seconds
      Then Alice still sees the last place with no newer report after 5 seconds

    Scenario: A new report after a quiet update shows where the person went
      Given Alice is watching Bob live
      And Alice requests an update after 5 seconds
      When Bob opens Settings
      Then Alice sees a new report within 5 seconds
      And Alice sees Bob's place in the app is Settings within 5 seconds

    Scenario: A fresh report can confirm that someone stayed in the same place
      Given Alice is watching Bob live
      And Bob looks at his sign-in methods
      And Alice sees Bob's place in the app is his sign-in methods within 5 seconds
      When Alice requests an update after 10 minutes
      Then Alice sees a new report within 5 seconds
      And Alice sees Bob's place in the app is his sign-in methods within 5 seconds

    Scenario: A person without permission cannot watch someone live
      Given Bob is not authorized to watch someone live
      And Carol is using the app now
      When Bob watches Carol live
      Then Bob is told that permission is required
      And Bob does not see Carol's place in the app

  Rule: Watching a person live never shows their private details
    No counter-example: a person's private details are never shown to anyone watching live.

    Background:
      Given Alice is watching Bob live

    Scenario: The email address on a person's sign-in method stays hidden while they are watched live
      Given Bob is signed in with Google
      When Bob looks at his sign-in methods
      Then Alice sees Bob's place in the app is his sign-in methods within 5 seconds
      And Alice cannot see the email address of Bob's Google sign-in method

    Scenario: What a person searches for stays hidden while they are watched live
      When Bob searches for "carol"
      Then Alice sees Bob's place in the app is people search within 5 seconds
      And Alice cannot see what Bob searched for

  Rule: Watching live stops when the one watched is no longer online now
    No counter-example: while the one watched is online now, watching goes on, as the rule before shows.

    Scenario: Watching a person live stops when they close the app
      Given Alice is watching Bob live
      When Bob closes the app
      Then Alice is told Bob is no longer online now within 30 seconds
