@domain:friends
Feature: First play and friend discovery
  Alice wants to find people she knows through mutual friends and make her own profile easy to recognize.

  Scenario: A guest starts sign-in from their account
    Given Alice is a guest
    When Alice chooses to sign in from her account
    Then Alice can choose a sign-in method

  Scenario: A mutual friend makes an introduction
    Given Alice and Bob are friends
    And Bob and Carol are friends
    When Alice sends Carol a friend request from the suggested players
    Then Carol has a pending friend request from Alice

  Scenario: A new account chooses a recognizable profile
    Given Alice signs in for the first time without choosing a username
    When Alice opens her username from her profile
    Then Alice can edit her username
