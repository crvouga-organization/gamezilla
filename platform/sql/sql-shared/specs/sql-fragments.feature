@domain:sql
Feature: SQL fragment boundaries
  When product code splices a fragment into a statement, the fragment must
  not smuggle a second statement, a comment, or unbalanced parentheses,
  so every fragment guard rejects statement-boundary markers and requires
  balanced parentheses.

  Rule: Fragments forbid statement-boundary markers

    Scenario: A semicolon is a statement boundary in any fragment
      Given the fragment "SELECT 1; DROP TABLE t"
      When it is checked as a raw fragment
      Then it is rejected as a statement boundary

    Scenario: Line and block comment markers are forbidden in any fragment
      Given the fragment "a -- b"
      When it is checked as a raw fragment
      Then it is rejected as a comment
      Given the fragment "a /* b */"
      When it is checked as a raw fragment
      Then it is rejected as a comment

    Scenario: The same markers are forbidden in ORDER BY and OFFSET/LIMIT fragments
      Given the fragment "name; DROP TABLE t"
      When it is checked as an ORDER BY fragment
      Then it is rejected as a statement boundary
      Given the fragment "10 -- comment"
      When it is checked as an OFFSET/LIMIT fragment
      Then it is rejected as a comment

  Rule: Fragments require balanced parentheses

    Scenario: An extra closing parenthesis is rejected
      Given the fragment "name)"
      When it is checked as an ORDER BY fragment
      Then it is rejected as unbalanced

    Scenario: An unclosed opening parenthesis is rejected
      Given the fragment "(name"
      When it is checked as an ORDER BY fragment
      Then it is rejected as unbalanced

  Rule: Batching and bound values stay within published limits

    Scenario: A chunk size below two is rejected
      Given a chunk size of 1
      When chunks are planned
      Then the plan is rejected

    Scenario: A chunk size of two or more is accepted
      Given a chunk size of 2
      When chunks are planned
      Then the plan counts ceil(items / chunk size) chunks

    Scenario: At least one bound value is always allowed
      Given the bound-value limit
      Then it is at least 1
