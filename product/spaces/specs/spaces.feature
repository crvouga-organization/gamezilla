@domain:spaces @synthetic
Feature: Spaces
  When people host and join spaces, they want spaces to open in this
  environment, so they can play together.

  Rule: Spaces can open in this environment and the app can take people into one
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: People can host and join spaces in this environment
      Given Alice opens a space in this environment
      When Bob joins using the link Alice shares
      Then Bob is in the space Alice opened
      And the space service is available to the app
