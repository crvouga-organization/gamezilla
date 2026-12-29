@domain:play
Feature: The daily matched game allowance
  Players can keep finding opponents across games without a daily limit.
  Where a daily allowance is set, players can see how many starts remain
  and finish any game session already under way.

  Rule: Guests and accounts have unlimited matched games by default
    No counter-example: prior starts alone never block the next search.

    Scenario: A guest can seek after many matched games
      Given Alice is a guest who has started 25 matched games today
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: A free account can seek after many matched games
      Given Alice has a free account that started 25 matched games today
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: A guest has no countdown after seven matched games
      Given Alice is a guest who has started 7 matched games today
      When Alice opens finding an opponent
      Then Alice is not shown how many matched games remain today

  Rule: A configured matched game allowance applies when a game session starts

    Scenario: A guest's tenth matched game of the day can still be sought
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 9 matched games today
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: A guest past today's matched game allowance is offered usage details
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 10 matched games today
      When Alice seeks an opponent for the game
      Then Alice is told no new matched game can start because today's matched game allowance is used
      And Alice is offered their matched game usage
      And Alice is not waiting for an opponent

  Rule: Matched games of every game count toward the same daily matched game allowance

    Scenario: A guest's tenth matched game of the day can be sought after matched games of another game
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 9 matched games of another game today
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: A guest who used today's matched game allowance in another game cannot seek an opponent for the game
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 10 matched games of another game today
      When Alice seeks an opponent for the game
      Then Alice is told no new matched game can start because today's matched game allowance is used
      And Alice is not waiting for an opponent

  Rule: Only matched games that got under way use the matched game allowance
    No counter-example: a matched game under way is counted, as shown by the refusal at ten starts.

    Background:
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 9 matched games today

    Scenario: A matched game aborted before it was under way uses none of the matched game allowance
      Given Alice's matched game with Bob was aborted before it was under way
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: A search that was stopped uses none of the matched game allowance
      Given Alice has stopped seeking an opponent
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

  Rule: Reaching the matched game allowance never interrupts a matched game
    No counter-example: the matched game allowance only refuses a new matched game, never one already begun.

    Scenario: A guest's tenth matched game of the day goes on
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 9 matched games today
      And Alice has an unfinished matched game with Bob
      When Alice opens finding an opponent
      Then Alice keeps her matched game with Bob

  Rule: A person is shown how many matched games remain today only when 3 or fewer do

    Scenario: A guest with 3 matched games left today is shown them
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 7 matched games today
      When Alice opens finding an opponent
      Then Alice can read that 3 matched games remain today

    Scenario: A guest with 4 matched games left today is not shown a count
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who has started 6 matched games today
      When Alice opens finding an opponent
      Then Alice is not shown how many matched games remain today

  Rule: A new day brings a fresh matched game allowance
    No counter-example: matched games started today count toward the configured limit.

    Scenario: Matched games started before today do not count
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice is a guest who started 10 matched games before today
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

  Rule: A configured daily allowance applies to free accounts too

    Scenario: A free account at the daily limit cannot start another search
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice has a free account that started 15 matched games today
      When Alice seeks an opponent for the game
      Then Alice is told no new matched game can start because today's matched game allowance is used
      And Alice is not waiting for an opponent

    Scenario: A free account seeks an opponent after many matched games today
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice has a free account that started 14 matched games today
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

  Rule: Previously earned matched game credits last until midnight UTC
    Existing credits are shared across devices and games. They do not change
    puzzle starts or the unfinished game limit. No new credits are offered.

    Scenario: Three existing credits cover the eighteenth matched game
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice has a free account that started 17 matched games today
      And Alice has three matched game credits from today
      When Alice seeks an opponent for the game
      Then Alice can stop seeking an opponent

    Scenario: Three existing credits run out after eighteen matched games
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice has a free account that started 18 matched games today
      And Alice has three matched game credits from today
      When Alice seeks an opponent for the game
      Then Alice is told no new matched game can start because today's matched game allowance is used
      And Alice is not waiting for an opponent

    Scenario: Unused credits expire at midnight
      Given Alice plays with a daily matched game allowance of 10 for guests and 15 for free accounts
      And Alice has a free account that started 15 matched games today
      And Alice has three matched game credits from just before today
      When Alice seeks an opponent for the game
      Then Alice is told no new matched game can start because today's matched game allowance is used
      And Alice is not waiting for an opponent
