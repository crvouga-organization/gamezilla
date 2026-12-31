@domain:app-shell
Feature: Preparing and releasing an environment
  When the team prepares an environment or puts out a new edition, the team
  wants a release already started to keep going, so people always receive a
  complete edition.

  Rule: A failed preparation still lets the team open the environment
    No counter-example: preparation that finishes also lets the team open the environment.

    Scenario: A failed preparation tells the team and still opens the environment
      Given preparation of the environment cannot finish
      When the team prepares that environment
      Then the team is told preparation could not finish
      And the team can still open the environment

  Rule: One release does not replace another release's check
    No counter-example: a release with no other release running has nothing to replace.

    Scenario: One release does not replace another release's check
      Given a release check for a release is still running
      When the team starts another release
      Then the earlier release's check is still running

  Rule: A release that has started is not undone
    No counter-example: a release that has not started changes nothing.

    Scenario: Starting another release keeps the unfinished one going
      Given a release is unfinished
      When the team starts another release
      Then the unfinished release is still unfinished

    Scenario: Stopping a release that has started does not undo it
      Given a release has started
      When the team stops that release
      Then that unfinished release is not undone
