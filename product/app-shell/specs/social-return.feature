@domain:app-shell
Feature: Acting on friend requests
  A player wants to know whom they have befriended and which requests still need attention.

  Rule: Accepting a request creates one friendship and ending a request removes its actions

    Scenario: An incoming friendship becomes discoverable and can be removed
      When Alice accepts Bob’s request, finds Bob in her friends and confirms removal
      Then Alice can ask Bob again and Bob is absent from her friends list

    Scenario: Inbox outcomes do not revive ended requests
      When Alice opens Bob’s request, tries to accept while offline, retries online and Bob archives the acceptance notice
      Then the request stays out of her inbox, the notice stays out of his and their friendship remains
