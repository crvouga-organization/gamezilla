@domain:hearts
Feature: Finish a matched game of Hearts when a player leaves
  When a player in a matched game of Hearts stops playing or resigns, the other three want a stand-in to take that side after a short wait, so they can finish their Hearts game and only the player who left loses by it.

  Rule: A player has 30 seconds to play a card before a stand-in takes their side

    Scenario: A stand-in plays for a player who stopped playing
      Given Alice, Bob, Carol and Dave have a matched game of Hearts
      And the player whose turn it is has stopped playing
      When 31 seconds pass
      Then a stand-in has played a card for the player who left
      And the other three players are still playing

    Scenario: A player who plays in time keeps their side
      Given Alice, Bob, Carol and Dave have a matched game of Hearts
      And 29 seconds have passed since the turn began
      When the player whose turn it is plays a card
      Then every player still has their own side

  Rule: A player may take back their side until the Hearts game is over, unless they are seeking other people

    Scenario: A player who returns takes back their side
      Given Alice, Bob, Carol and Dave have a matched game of Hearts
      And a stand-in is playing for a player who left
      When the player who left takes back their side
      Then every player still has their own side

    Scenario: A player who is seeking other people cannot take back their side
      Given Alice, Bob, Carol and Dave have a matched game of Hearts
      And a stand-in is playing for a player who left
      And the player who left is seeking other people
      When the player who left tries to take back their side
      Then a stand-in still plays for the player who left

  Rule: A player who resigns leaves the others playing
    No counter-example: once every player has played a card, resigning never ends the Hearts game for the others.

    Scenario: The other three play on after a player resigns
      Given Alice, Bob, Carol and Dave have a matched game of Hearts
      And every player has played a card
      When a player resigns the matched game
      Then a stand-in still plays for the player who left
      And the other three players are still playing

  Rule: Only the player who left loses rating for leaving
    No counter-example: nobody who stayed to the end is scored as having left.

    Scenario: The Hearts game ends without the player who left
      Given Alice, Bob, Carol and Dave have a matched game of Hearts
      And a stand-in is playing for a player who left
      When the other three play the Hearts game to its end
      Then the player who left has lost and one of the others or a draw is the result
