@domain:spaces
Feature: A space created with no connection meets the account's other device
  A signed-in host can keep a space on one device or prepare its link
  while offline. When the connection returns, the account's other device
  can open the spaces the host chose to share, up to the hosting limit.

  Rule: Another device does not see a space until the device that created it has a connection

    Scenario: The other device is not offered the space while the host is still offline
      Given Alice is hosting a space created offline
      And Alice is also signed in on another device
      When Alice's other device returns to their space
      Then Alice is not offered to return to their space on her other device

    Scenario: Reconnecting leaves an unshared space on the device that created it
      Given Alice signs in for the first time without choosing a username
      And Alice is also signed in on another device
      And Alice is hosting a space created offline
      And the connection has come back
      And Alice has waited at her space for 25 seconds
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
      And Alice asks to prepare both space links while offline
      When the connection comes back
      Then Alice hosts 2 spaces
      And Alice is not shown a hosting limit

    Scenario: A hosting limit of one keeps the earlier space
      Given Alice has a hosting limit of 1 space
      And Alice is hosting a space created offline on her phone and a later space created offline on her other device
      And Alice asks to prepare both space links while offline
      When the connection comes back
      Then Alice hosts 1 space
      And Alice is told their hosting limit is reached
      And Alice's other device is in the space her phone created

    Scenario: A subscriber keeps both spaces created offline
      Given Alice is a subscriber hosting a space created offline on her phone and a later space created offline on her other device
      And Alice asks to prepare both space links while offline
      When the connection comes back
      Then Alice hosts 2 spaces
