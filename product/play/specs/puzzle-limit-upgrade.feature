@domain:play
Feature: A clear explanation of a configured daily puzzle limit
  When a daily allowance is set, a player can check usage and see when
  the next puzzle will be available.

  Rule: Reaching the daily puzzle limit offers usage details
    No counter-example: all players at a configured limit get usage guidance.

    Scenario: A guest at the daily limit can check usage
      Given Alice plays with a daily puzzle limit of 20 rated puzzles for guests
      And Alice is a guest who has finished today's last allowed puzzle
      When Alice asks for another puzzle
      Then Alice is told no new puzzle can start because today's allowance is used within 15 seconds
      And Alice is offered their puzzle usage
