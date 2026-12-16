@domain:journeys
Feature: Joining from a link, and reopening after a lost connection
  Guests use a link to join an open space. A returning player who lost
  their connection can reopen the app on the tabs after reconnecting.

  Rule: Anyone with a space link can join that open space

    Scenario: A guest joins an open space from its link
      Given a person is hosting a space
      When a guest joins the space from the link
      Then the guest is in the space

    Scenario: A guest cannot join from a link to a space that has stopped
      Given a person has stopped the space
      When a guest joins the space from the link
      Then the guest is told the space has stopped

    Scenario: The guest returns to Spaces from a stopped link
      Given a person has stopped the space
      When a guest follows its stopped link and returns to Spaces
      Then the guest is offered a new space and the stopped game stays closed

    Scenario: A guest who leaves can join the same space again
      Given a person is hosting a space
      When a guest joins from its link and confirms leaving
      Then the guest can rejoin and the host still has the same open space

    Scenario: A guest rejoins while the same space is still open
      Given a person is hosting a space
      When a guest joins from its link, leaves and joins again
      Then the guest is back in the host’s space with the choice to leave

  Rule: After a device goes offline, reconnecting allows reopening onto the tabs
    No counter-example: a fresh device has never opened the app, so this rule is not about it.

    Scenario: The app reopens onto the tabs after the connection returns
      Given the app has been opened on a fresh device
      And the device is offline
      When the connection returns and they reopen the app
      Then the app gets past its opening screen onto the tabs
