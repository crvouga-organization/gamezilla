@domain:journeys
Feature: Joining from a link, and reopening after a lost connection
  Joining someone else's space needs a connection. A returning player
  can reopen a saved app for local play while that connection is missing.

  Rule: Anyone with a space link can join that open space

    Scenario: A guest joins an open space from its link
      Given a person is hosting a space
      When a guest joins the space from the link
      Then the guest is in the space

    Scenario: A guest cannot join from a link to a space that has stopped
      Given a person has stopped the space
      When a guest joins the space from the link
      Then the guest is told the space has stopped

  Rule: After playing offline a returning player can still reopen online
    No counter-example: a fresh device has never opened the app, so this rule is not about it.

    Scenario: The app reopens onto the tabs after the connection returns
      Given the app has been opened on a fresh device
      And the device is offline
      When the connection returns and they reopen the app
      Then the app gets past its opening screen onto the tabs
