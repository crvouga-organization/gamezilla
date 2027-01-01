@domain:connect-four
Feature: Play Connect Four with bots
  When Alice chooses a bot, she wants an opponent at her chosen difficulty, so she can play either side against it.

  Rule: Stronger bots take a victory and defend an immediate threat
    No counter-example: when no defense can prevent defeat, the bot still makes a legal drop.

    Scenario: A Hard bot takes its winning column
      Given a Hard Connect Four bot can win on its turn
      When the Connect Four bot plays
      Then the Connect Four bot wins immediately

    Scenario: A Hard bot blocks the opponent's winning column
      Given a Hard Connect Four bot can prevent the opponent's next-turn victory
      When the Connect Four bot plays
      Then the opponent has no immediate Connect Four victory

  Rule: Pop Out hints explain an immediate threat before revealing the defense

    Scenario: Removing a support in another column stops a winning pop
      Given Alice is practicing Connect Four against a bot that can win by popping column 4
      When Alice asks for the Connect Four hints
      Then the first hint warns about a winning pop and marks more than one column
      And the final hint explains why the same pop in column 4 would now win for Alice

  Rule: Pop Out review explains who won when the discs fell

    Scenario: The same pop connects both players' discs
      Given Alice can make a winning line for both players by popping column 4
      When Alice pops column 4 and reviews the finish
      Then the review explains that Alice wins because she made the pop
      And the rack distinguishes Alice's winning line from the bot's line

    Scenario: A pop gives the opponent a winning line
      Given Alice can make a winning line for the bot alone by popping column 4
      When Alice pops column 4 and reviews the finish
      Then the review explains why the bot wins without another turn

  Rule: Local practice uses proven results when it can evaluate every remaining continuation

    Scenario: Only one of the last two columns saves the draw
      Given Alice is practicing Connect Five with only columns 2 and 5 open
      When Alice asks for a hint in this Connect Five ending
      Then the first clue says a draw is possible without naming a column
      And the hint recommends the only draw in column 2 and marks column 5 as losing
