@domain:developer-tools
Feature: Recovering changes in independent examples
  The team needs to see which changes survive delay, expiry and interruption before relying on them in a game.

  Rule: A later result must survive the return of earlier work

    Scenario: Independent notes preserve offline writing and deletion
      When Alice saves her offline grocery list, removes it and then receives a delayed copy
      Then the list stays deleted for Alice on both devices even after they reconnect

    Scenario: Independent room ownership connects to its timed match
      When White claims an empty room, adds one to its tally and runs out of time in a five-second match
      Then Black wins and both players still see White’s room with a tally of one

    Scenario: Maintenance interruption, recovery and retirement stay explicit
      When a maintenance run stops after its first write, runs again and later retires an unused index on note writers
      Then the interrupted changes converge and only the eligible retired index disappears
