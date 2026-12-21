@domain:games
Feature: Private setups in a game session
  When a game session is of a game with a private setup, each person prepares theirs in secret during the opening phase of play before the first move, so nobody begins with an incomplete private setup or learns anyone else's. It holds for every game with a private setup that offers game sessions.

  Rule: Only a complete private setup can be chosen, and choosing it confirms it

    Background:
      Given Alice and Bob have started a game session awaiting both private setups

    Scenario: A complete private setup lets a person confirm it
      Given Bob has a complete private setup
      When Bob chooses his private setup
      Then Alice and Bob see Bob is ready

    Scenario: An incomplete private setup cannot be chosen
      Given Bob's private setup is incomplete
      When Bob chooses his private setup
      Then Bob is told his private setup is incomplete
      And Bob has not confirmed his private setup

  Rule: A private setup can change only before its person chooses it during the opening phase

    Scenario: A chosen private setup cannot change
      Given Alice and Bob have started a game session awaiting both private setups
      And Bob has chosen his private setup
      When Bob changes his private setup
      Then Bob is told his chosen private setup is final
      And Bob's private setup is unchanged

    Scenario: A private setup can change before it is chosen
      Given Alice and Bob have started a game session awaiting both private setups
      When Bob changes his private setup
      Then Bob sees his change to his private setup

    Scenario: A private setup cannot change once play moves past setup
      Given Alice and Bob have a game session under way
      When Bob changes his private setup
      Then Bob is told his chosen private setup is final
      And Bob's private setup is unchanged

  Rule: Only its own person sees a private setup, and everyone sees who is ready

    Background:
      Given Alice and Bob have started a game session awaiting both private setups
      And Carol is in Alice's space

    Scenario: Readiness is shown to everyone in the space
      Given Bob has a complete private setup
      When Bob chooses his private setup
      Then Alice and Carol see Bob is ready

    Scenario: A person's change to their private setup reaches nobody else
      When Bob changes his private setup
      Then Alice and Carol cannot see Bob's private setup

    Scenario: A device without a connection does not show readiness until the connection comes back
      Given Bob has a complete private setup
      And Carol's phone is offline
      When Bob chooses his private setup
      Then Carol does not see Bob is ready until the connection comes back

  Rule: A bot prepares its private setup at the start, and moves wait until every person has chosen theirs

    Scenario: A bot has a complete private setup when the game session starts
      Given Alice is ready for a game session against a bot
      When Alice starts the game session
      And Alice has a complete private setup
      And Alice chooses her private setup
      Then the game session is under way with the first side to move

    Scenario: A move before every private setup is chosen is refused
      Given Alice and Bob have started a game session awaiting both private setups
      And Alice has chosen her private setup
      And Bob's private setup is incomplete
      When Alice makes her first move
      Then Alice is told every side must choose a private setup first

  Rule: After play, each person still sees only their own private setup and what play revealed

    Background:
      Given Alice and Bob have a game session after Alice's first move
      And Alice has resigned the game session

    Scenario: The history shows a person their own private setup and what play revealed
      When Alice opens the game's history
      Then Alice sees her own private setup and what play revealed of Bob's

    @regression:finished-game-review-number-field-unreachable
    Scenario: Someone in the space reviewing the finished game session sees neither private setup
      Given Carol is in Alice's space
      When Carol reviews the starting position
      Then Carol cannot see either private setup

  Rule: A rematch starts with no private setups

    Scenario: A rematch needs new private setups
      Given Alice and Bob have a game session under way
      And Alice has resigned the game session
      When Alice asks for a rematch
      And Alice and Bob start the rematch game session
      Then neither person has a private setup in the new game session

    Scenario: An earlier private setup cannot confirm the rematch
      Given Alice has started a rematch of her finished game session with Bob
      When Bob chooses his private setup
      Then Bob is told his private setup is incomplete

  Rule: With a private setup, choosing a setup and starting need the connection, and a move against a bot shows no result until the connection returns

    Scenario: A person without a connection cannot choose their private setup
      Given Alice and Bob have started a game session awaiting both private setups
      And Bob has a complete private setup
      And Bob is offline
      When Bob chooses his private setup
      Then Bob is told the game needs a connection

    Scenario: An offline host cannot start a game session against a bot
      Given Alice is ready for a game session against a bot
      And Alice is offline
      When Alice starts the game session
      Then Alice is told the game needs a connection
      And the game session is still being set up

    Scenario: A move made offline shows no result until the connection comes back
      Given Alice has a game session under way against a bot
      And Alice is offline
      When Alice makes her move
      Then Alice's move shows no result until the connection comes back
      And the bot has not replied

    Scenario: A move made offline counts once the connection comes back
      Given Alice has a game session under way against a bot
      And Alice has made her move while offline
      When the connection comes back
      Then the game session keeps her move and the bot's reply
      And it is Alice's turn
