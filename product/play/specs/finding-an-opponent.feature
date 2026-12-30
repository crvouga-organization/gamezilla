@domain:play
Feature: Finding an opponent in every game
  When Alice wants another player, she wants an opponent for the game she chose, so the pair can start playing together.

  Search transitions
  An ongoing game takes precedence over an old search. An active search takes precedence over a previous result.

  • Loading or denied — Once access returns, show the host’s current search, game or result. If none exists, the host sees game choices and other people see that no game is available.
  • Idle or finished — Find and New opponent start a search when online and allowed. Show the wait immediately.
  • Starting — Repeating a choice keeps one search. A different choice stops the previous search before the new one starts.
  • A search belongs to its host and space. Leaving, stopping or ending that space ends the search. The controlling device renews it every 10 seconds. After 30 seconds without renewal it cannot pair or resume. A new search is required. A formed game survives the search cleanup.
  • Starting or waiting — Back and Cancel leave the search the same way. Either hides the wait and stops only that search, returning to the game's choices with the selected settings saved. If starting failed, there is nothing to stop.
  • Waiting — With too few players the rating range grows to its limit. The search belongs to the host in this space. Leaving or stopping the space ends it. Only the controlling online device renews the search. After 30 seconds without renewal it cannot pair or restart itself. An already formed game survives departure.
  • Starting or waiting — Once enough players accept, show private setup or the opening turn. Show the result if the game has already ended.
  • Stopping — If pairing happened first, show the game. Stop never aborts or resigns. Otherwise, after the search ends, return to where the person started.
  • Starting or stopping — On failure, show the latest known state and allow retry. A late reply cannot dismiss a newer search or game.
  • Any state — Leaving a space or losing access removes shared content. Check access again on return.

  Signed-in monitoring accounts can only fill seats with other signed-in monitors for the same game and choice. A monitor wait ends after two minutes or if it predates isolation. Guests, ordinary accounts and automated opponents keep their usual pool and wait duration.

  The host sees the game, rating range, elapsed time and a notice about automated players. Only known automated players have a Bot badge. A name alone says nothing about who is online. People watching either host see who is searching, without a seat or control over the search.

  Rule: Guests and accounts alike seek an opponent and play their matched game, given a connection

    Scenario: An account without a subscription can seek an opponent
      Given Alice has an account without a subscription and a connection
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: A guest can seek an opponent
      Given Alice is a guest
      And Alice is hosting a space
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: A guest is paired into a matched game like anyone
      Given Alice is a guest
      And Alice and Bob are seeking an opponent for the game
      When they are paired
      Then Alice and Bob receive the same new game on opposite sides

    @regression:matchmaking-offline-search-notice
    Scenario: An offline account cannot seek an opponent
      Given Alice has an account without a connection
      When Alice seeks an opponent for the game
      Then Alice is told finding an opponent needs a connection
      And Alice is not waiting for an opponent

  Rule: Subscription entitlement does not govern finding an opponent
    No counter-example: accounts without subscriptions and subscribers seek an opponent alike, so subscription entitlement refuses nothing here.

    Scenario: A subscriber can seek an opponent
      Given Alice is a subscriber
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: Losing subscription entitlement does not end a search
      Given Alice's subscription entitlement ended while she was seeking an opponent for the game
      When Alice opens finding an opponent
      Then Alice is still waiting with her same search

  Rule: A person with an unfinished matched game cannot seek another opponent

    Scenario: A person may seek an opponent again once their matched game is finished
      Given Alice's matched game with Bob is finished
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: Another device cannot seek a second unfinished matched game
      Given Alice has an unfinished matched game with Bob
      When Alice seeks an opponent for the game on another device
      Then Alice is told to finish her matched game first
      And Alice is offered to return to her matched game
      And Alice keeps her matched game with Bob

  Rule: People are paired only for the same game

    @regression:matched-game-seeded-initial-position
    Scenario: Compatible people receive one new game on opposite sides
      Given Alice and Bob are seeking an opponent for the game
      When they are paired
      Then Alice and Bob receive the same new game on opposite sides

    Scenario: Someone seeking another game is never paired for this one
      Given Alice seeks an opponent for the game and Bob seeks an opponent for another game
      When they are paired
      Then Alice and Bob are not paired together

  Rule: One pairing gives its two people one matched game
    No counter-example: opening finding an opponent again never pairs anyone again or starts another matched game.

    Scenario: Opening finding an opponent again keeps the same matched game
      Given Alice has an unfinished matched game with Bob
      When Alice opens finding an opponent
      Then Alice and Bob keep the same matched game and board

  Rule: Someone who stops seeking is no longer waiting, and a search that became a matched game has nothing to stop

    Scenario: Alice is no longer waiting once she stops seeking
      Given Alice is seeking an opponent for the game
      When Alice stops seeking an opponent
      Then Alice is no longer waiting for an opponent

    Scenario: A person cannot stop a search that already became a matched game
      Given Alice has an unfinished matched game with Bob
      When Alice stops seeking an opponent
      Then Alice is told she has no search to stop
      And Alice keeps her matched game with Bob

    Scenario: A person with no search is told there is nothing to stop
      Given Alice has an account without a subscription and a connection
      When Alice stops seeking an opponent
      Then Alice is told she has no search to stop
      And Alice is not waiting for an opponent

    @regression:matchmaking-offline-search-notice
    Scenario: An offline person keeps the search she cannot stop
      Given Alice is seeking an opponent for the game
      And Alice is offline
      When Alice stops seeking an opponent
      Then Alice is told finding an opponent needs a connection
      And Alice is still waiting with her same search
