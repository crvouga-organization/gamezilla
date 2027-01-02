@domain:app-shell
Feature: Explore people and their spaces
  Someone opens Explore to find people to play with: their friends, the people
  they may know, and the spaces those people are in.

  Rule: A space reaches people its host may know only while the host shows it
    People who may know each other have a friend in common or share a space. A
    new space is for the people who get its link. Friends of the host still see
    it, because they see where their friends play.

    Scenario: A new space is not shown to a friend of a friend
      Given Alice and Bob have a friend in common
      And Alice is hosting a space
      When Bob explores
      Then Bob is not shown Alice's space to join

    Scenario: The host shows the space in Explore
      Given Alice and Bob have a friend in common
      And Alice is hosting a space
      When Alice shows the space in Explore
      And Bob explores
      Then Bob is shown Alice's space to join within 20 seconds

    Scenario: The host stops showing the space in Explore
      Given Alice and Bob have a friend in common
      And Alice is hosting a space
      And Alice has shown the space in Explore
      When Alice stops showing the space in Explore
      And Bob explores
      Then Bob is not shown Alice's space to join

    Scenario: A space shown in Explore does not reach a stranger
      Given Alice and Bob have signed in without knowing each other
      And Alice is hosting a space
      When Alice shows the space in Explore
      And Bob explores
      Then Bob is not shown Alice's space to join
