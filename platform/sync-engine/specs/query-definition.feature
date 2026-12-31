@domain:sync-engine
Feature: Query definition rules
  When a query is defined, the definition must state exactly what it
  returns and how it is cached, so a bookmarked or shared-cache query
  cannot also batch, and a query that changes with others names the
  owner whose changes it follows.

  Rule: Bookmarks and shared-cache topics exclude batching

    Scenario: A bookmarked query may not declare runMany or a shared-cache topic
      Given a query with a bookmark
      Then it may not declare runMany
      And it may not declare a shared-cache topic

    Scenario: A shared-cache query may not declare a bookmark
      Given a query with a shared-cache topic
      Then it may not declare a bookmark

  Rule: Changes also with requires the owner

    Scenario: A query that changes with others must change with the owner
      Given a query with changesAlsoWith
      Then its changesWith is the owner

  Rule: A run must return exactly the declared hydrates

    Scenario: Run keys must match the declared hydrates
      Given a query declaring hydrates
      When its run returns different table keys
      Then the query is rejected

    Scenario: A runMany must answer every request
      Given a query with runMany
      When runMany returns fewer results than requested
      Then the query is rejected
