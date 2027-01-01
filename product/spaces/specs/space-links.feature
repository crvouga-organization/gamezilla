@domain:spaces
Feature: What a space's link leads to
  When a person follows a space link, they want to know where it leads: into
  an open space, or plainly to a space that has stopped or does not exist, so
  they are never left with a blank or endless wait.

  Rule: A space link says whether its space is open, stopped or cannot be found

    Scenario: The link to an open space offers joining
      Given Alice is hosting a space
      When Bob opens Alice's space link
      Then Bob is offered to join

    Scenario: Opening the link to a stopped space says it has stopped
      Given Alice has hosted a space and stopped it
      When Bob opens Alice's space link
      Then Bob sees the space has stopped within 15 seconds
      And Bob is not offered to join

    Scenario: A stop already shared is still shown while the host is offline
      Given Alice has hosted a space and stopped it
      And Alice is offline
      When Bob opens Alice's space link
      Then Bob sees the space has stopped within 15 seconds
      And Bob is not offered to join

    Scenario: The link to a stopped space says it has stopped
      Given Alice and Bob are guests
      And Alice has hosted a space and stopped it
      When Bob joins the space from the link
      Then Bob sees the space has stopped within 15 seconds
      And Bob is not offered to join

    @regression:space-link-not-found-premature
    Scenario: A link to a space that never existed says so
      Given Bob is a guest
      When Bob opens a link to a space that does not exist
      Then Bob is told the space cannot be found within 15 seconds
      And Bob is offered the way back to Spaces

  Rule: A guest's space is on their device until someone follows its link
    A guest's space starts on the device alone. Following its link rings at
    that device, which then lets that person in.

    Opening People or the space menu keeps the space on the host's device.
    The host can choose Prepare link. A refusal or a wait for confirmation
    leaves the clipboard untouched and the share sheet closed. Once the
    space is ready, the host can choose Copy link or Share link. An already
    shared space offers that choice immediately.

    Scenario: A person gets in while the host waits at their space
      Given Alice is a guest
      And Alice has started a space without sharing it
      And Alice has waited at her space for 25 seconds
      When Bob opens the address of Alice's space
      Then Bob is offered to join

    Scenario: A person who was too early gets in once the host takes the link
      Given Alice is a guest
      And Alice has started a space without sharing it
      And Bob has opened the address of Alice's space and found nothing
      When Alice takes the link to the space
      Then Bob is offered to join

    Scenario: A person who came while the host was away gets in when they return
      Given Alice is a guest
      And Alice has started a space without sharing it
      And Alice has waited at her space for 25 seconds
      And Alice is offline
      And Bob has opened the address of Alice's space and found nothing
      When Alice comes back online
      Then Bob is offered to join within 60 seconds

  Rule: Opening the same space link again shows where it leads
    No counter-example: the space and its host have not changed between openings.

    @regression:space-link-reopen-auto-joined
    Scenario: Opening an open space's link again still offers joining
      Given Alice is hosting a space
      And Bob has opened Alice's space link
      When Bob opens the space link again
      Then Bob is offered to join

    Scenario: Opening a stopped space's link again still says it has stopped
      Given Alice has hosted a space and stopped it
      And Bob has opened Alice's space link
      When Bob opens the space link again
      Then Bob sees the space has stopped within 15 seconds
      And Bob is not offered to join

    Scenario: Opening a missing space's link again still says it cannot be found
      Given Bob has opened a link to a space that does not exist
      When Bob opens the space link again
      Then Bob is told the space cannot be found within 15 seconds
      And Bob is offered the way back to Spaces

    Scenario: Opening an offline host's link again still says the host is offline
      Given Alice is hosting a space
      And Alice is offline
      And Bob has opened Alice's space link
      When Bob opens the space link again
      Then Bob is told the host is offline within 20 seconds
      And Bob is not offered to join
