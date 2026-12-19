@domain:friends
Feature: First play and friend discovery
  Scenario: A guest starts sign-in from Spaces
    Given Alice is a guest
    When Alice chooses to sign in from Spaces
    Then Alice can choose a sign-in method

  Scenario: A mutual friend makes an introduction
    Given Alice and Bob are friends
    And Bob and Carol are friends
    When Alice adds Carol from the suggested players
    Then Carol has a pending friend request from Alice

  Scenario: A new account chooses a recognizable profile
    Given Alice signs up without choosing a username
    When Alice chooses to complete her profile from Spaces
    Then Alice can edit her username
