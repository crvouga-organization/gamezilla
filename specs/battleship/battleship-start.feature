@domain:battleship
Feature: Start shooting in Battleship
  When Alice and Bob start Battleship, they place their fleets in the opening phase of play, and shooting begins only once both fleets are confirmed, so nobody shoots at an incomplete fleet.

  Rule: Shooting begins once both players have confirmed their fleets

    Scenario: Confirming both fleets gives the first player the first turn
      Given Alice is ready for the game session with a random fleet
      And Bob has a random fleet
      When Bob becomes ready for the game session
      Then Alice has the Battleship turn

    Scenario: Shooting cannot begin while a fleet is incomplete
      Given Alice is ready for the game session with a random fleet
      And Bob has placed four of his five ships
      When Bob becomes ready for the game session
      Then Bob is told his fleet is incomplete
      And Bob is not ready for the game session

    Scenario: A player without a connection cannot confirm their fleet
      Given Alice is placing her Battleship fleet
      And Alice has a random fleet
      And Alice is offline
      When Alice becomes ready for the game session
      Then Alice is told the game needs a connection

    Scenario: A shot before both fleets are confirmed is refused
      Given Alice is placing her Battleship fleet
      When Alice shoots at C3
      Then Alice is told shooting begins once every fleet is ready
      And Alice's targeting board is empty
