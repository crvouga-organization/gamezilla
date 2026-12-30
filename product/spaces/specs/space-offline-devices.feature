@domain:spaces
Feature: A space created with no connection meets the account's other device
  When a person starts a space with no connection, they want their other
  device to meet that space once the connection is back, so the account
  hosts the spaces the hosting limit allows.

  Rule: Another device does not see a space until the device that created it has a connection

    Scenario: The other device is not offered the space while the host is still offline
      Given Alice is hosting a space created offline
      And Alice is also signed in on another device
      When Alice's other device returns to their space
      Then Alice is not offered to return to their space on her other device

    Scenario: The lobby lists the space once the connection comes back
      Given Alice is hosting a space created offline
      And Alice is also signed in on another device
      When the connection comes back
      Then Alice's lobby lists Alice's space
      And Alice hosts 1 space

    Scenario: The other device can return once the connection is back
      Given Alice is hosting a space created offline
      And the connection has come back
      When Alice returns to their space on another device
      Then Alice's other device is in the same space
      And Alice hosts 1 space

  Rule: Both spaces created offline stay open unless a hosting limit is set

    Scenario: An account without a subscription keeps both spaces created offline
      Given Alice is hosting a space created offline on her phone and a later space created offline on her other device
      When the connection comes back
      Then Alice hosts 2 spaces
      And Alice is not shown a hosting limit

    Scenario: A hosting limit of one keeps the earlier space
      Given Alice has a hosting limit of 1 space
      And Alice is hosting a space created offline on her phone and a later space created offline on her other device
      When the connection comes back
      Then Alice hosts 1 space
      And Alice is told their hosting limit is reached
      And Alice's other device is in the space her phone created

    Scenario: A subscriber keeps both spaces created offline
      Given Alice is a subscriber hosting a space created offline on her phone and a later space created offline on her other device
      When the connection comes back
      Then Alice hosts 2 spaces
