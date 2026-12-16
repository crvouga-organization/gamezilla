@domain:spaces @synthetic
Feature: Seeing each other play
  When people are in a space together, each wants to see what the others do
  within moments, in every environment, so they can play together, and
  nobody outside the team may listen in or disturb them.

  Rule: What happens in a space reaches everyone in it, and nobody outside the team can listen in
    No counter-example: the team checks this from outside, and nothing a person does is refused.

    Scenario: What happens in a space can reach everyone in it
      Given Alice opens a space in this environment
      And Bob joins using the link Alice shares
      When Alice invites Bob to play Black in their space
      Then Bob sees the invitation from Alice to play Black
      And an unidentified listener is refused access to what happens in a space

    Scenario: The app can pass on what happens in a space
      Then the space update service answers its health check successfully

    Scenario: People's apps follow this environment's spaces
      Then people’s apps are directed to the space updates service in this same environment

    Scenario: Nobody can listen in on spaces with a well-known password
      Then nobody can listen in on spaces or disturb them with the default password
      And nobody can listen in on spaces or disturb them with a publicly known password
