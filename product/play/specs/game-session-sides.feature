@domain:play
Feature: Choose each side of a game session
  When setting up a game session, its creator wants to choose who plays each side, so a game session fits people and open sides, or a bot.

  Rule: The creator changes the participants only before the game session starts

    Scenario: The creator opens her own side before the game session starts
      Given Alice is setting up a game session
      When Alice opens the first side
      Then the first side is open

    Scenario: Starting freezes the participants
      Given Alice and Bob have a game session under way
      When Alice closes the second side
      Then Alice is told the game session has already started

  Rule: Opening a side removes its earlier choice before the game session starts

    Scenario: Opening a person's side makes it available to someone else
      Given Alice is setting up a game session with Bob on the second side
      When Alice opens the second side
      Then the second side is open

    Scenario: A side cannot be opened once the game session is under way
      Given Alice and Bob have a game session under way
      When Alice opens the second side
      Then Alice is told the game session has already started

  Rule: A bot game starts with bots in every other seat. Friends can fill spare open seats with bots at offered strengths while keeping at least two places for people

    Scenario: A game session against a bot gives every other side to a bot
      Given Alice is hosting a space
      When Alice creates a game session against a bot
      Then the first side is Alice
      And the second side is a bot

    Scenario: The creator chooses the second side against a bot
      Given Alice is setting up a game session against a bot
      When Alice takes the second side
      Then the second side is Alice
      And the first side is a bot

    Scenario: A two-seat game session with people has no spare seat for a bot
      Given Alice is setting up a game session
      When Alice assigns a bot to the second side
      Then Alice cannot assign a bot to the second side
      And the second side is open

  Rule: One person takes at most one side, so taking another side swaps the two

    Scenario: The creator takes the second side instead of the first
      Given Alice is setting up a game session
      And Alice has opened the first side
      When Alice takes the second side
      Then the second side is Alice

    @regression:seated-player-refused-an-open-seat
    Scenario: A seated participant claims the open side and leaves their own side open
      Given Alice is setting up a game session
      When Alice claims the second side
      Then the second side is Alice
      And the first side is open

    Scenario: The creator takes the side of an accepted person, who moves to the creator's side
      Given Alice is setting up a game session with Bob on the second side
      And Alice and Bob are ready for the game session
      When Alice takes the second side
      Then the first side is Bob and the second side is Alice
      And neither person is ready for the game session

    Scenario: A participant cannot claim a side that someone else has
      Given Alice is setting up a game session with Bob on the second side
      When Bob claims the first side
      Then Bob is told that side is not open

    Scenario: A person who has a side cannot be invited to another
      Given Alice is setting up a game session with Bob on the second side
      And Alice has opened the first side
      When Alice invites Bob to the first side
      Then Alice is told a person cannot take both sides

  Rule: Swapping the sides requires people to become ready again

    Scenario: The creator swaps accepted people
      Given Alice is setting up a game session with Bob on the second side
      And Alice and Bob are ready for the game session
      When Alice swaps the sides
      Then the first side is Bob and the second side is Alice
      And neither person is ready for the game session

    Scenario: Sides cannot swap once the game session is under way
      Given Alice and Bob have a game session under way
      When Alice swaps the sides
      Then Alice is told the game session has already started

  Rule: A closed side cannot be claimed

    Scenario: The creator closes an unoccupied side
      Given Alice is setting up a game session
      When Alice closes the second side
      Then the second side is closed

    Scenario: A closed side refuses another person
      Given Alice is setting up a game session
      And Alice has closed the second side
      When Bob claims the second side
      Then Bob is told that side is not open

  Rule: Each participant sees their own side nearest them, and everyone else sees the first side nearest
    No counter-example: nobody chooses where the sides sit; it follows the side each person has taken.

    Scenario: Each participant sees their own side nearest when the game session starts
      Given Alice is setting up a game session with Bob on the second side
      And Alice and Bob are ready for the game session
      When Alice starts the game session
      Then Bob sees the second side nearest him
      And Alice sees the first side nearest her

    Scenario: A watcher sees the first side nearest
      Given Alice is setting up a game session with Bob on the second side
      And Alice and Bob are ready for the game session
      And Carol is in Alice's space
      When Alice starts the game session
      Then Carol sees the first side nearest her

    Scenario: Swapping the sides puts each person's new side nearest them
      Given Alice is setting up a game session with Bob on the second side
      And Alice has swapped the sides
      And Alice and Bob are ready for the game session
      When Alice starts the game session
      Then Alice sees the second side nearest her
      And Bob sees the first side nearest him
