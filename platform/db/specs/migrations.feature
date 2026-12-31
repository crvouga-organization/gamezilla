@domain:db
Feature: Versioned migrations are applied exactly once, in order
  When a database is brought up to date, the operator wants every migration
  applied once and in version order, so deploys are repeatable and auditable.

  Rule: Applying is idempotent
    Scenario: Re-applying a converged directory performs no writes
      Given a directory with two applied migrations
      When the migrator applies it again
      Then no migration is applied
      And the recorded applications are unchanged

  Rule: Editing an applied file is refused
    Scenario: A hash mismatch against the manifest stops the run
      Given an applied migration whose file was edited
      When the migrator loads the directory
      Then loading fails before any database write
      And the error names the manifest mismatch

  Rule: History never goes backwards
    Scenario: A pending file older than the newest applied migration is refused
      Given a database with the second migration applied
      And a first migration file added afterwards
      When pending migrations are computed
      Then computation fails with a non-linear problem

  Rule: Lint gates apply
    Scenario: A destructive migration is refused before execution
      Given a pending migration that drops a table
      When the migrator applies it
      Then no migration in the directory is executed
      And the lint diagnostic names the destructive change

  Rule: A failed transactional migration leaves no trace
    Scenario: A statement fails after an earlier statement succeeded
      Given a transactional migration whose second statement fails
      When the migrator applies it
      Then the first statement is rolled back
      And nothing is recorded as applied
@domain:db
Feature: Declarative schemas generate versioned migrations
  When a declared schema changes, the developer wants the diff captured as a
  reviewed SQL file, so the same change can be planned, linted and applied
  in CI without hand-writing SQL.

  Rule: Index changes are never transactional on PostgreSQL
    Scenario: A plan creates an index
      Given a declared schema with a new index on an empty database
      When the plan is rendered as a migration
      Then the index statement uses CREATE INDEX CONCURRENTLY
      And the migration is marked non-transactional

  Rule: Generated migrations pass the lint gate
    Scenario: A plan only adds tables and nullable columns
      Given a declared schema planned against an empty catalog
      When the plan is rendered as a migration
      Then the generated file has no lint errors
