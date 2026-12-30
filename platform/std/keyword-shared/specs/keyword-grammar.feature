@domain:keyword
Feature: Namespaced keyword grammar
  When shared code names a wire value, it wants one spelling that every
  language and package accepts, so a keyword is a dot-separated kebab
  namespace, a single slash, and a kebab local name, within fixed bounds.

  Rule: Segments are lowercase kebab-case of bounded length

    Scenario: A segment of exactly two characters is the shortest accepted
      Given the segment "ab"
      Then it is a valid kebab segment

    Scenario: A one-character segment is too short
      Given the segment "a"
      Then it is not a valid kebab segment

    Scenario: A segment of sixty-four characters is the longest accepted
      Given a segment of 64 lowercase letters
      Then it is a valid kebab segment

    Scenario: Camel, snake and non-ASCII segments are rejected
      Given the segment "syncRejectedAt"
      Then it is not a valid kebab segment
      Given the segment "foo_bar"
      Then it is not a valid kebab segment
      Given the segment "тitle"
      Then it is not a valid kebab segment

  Rule: A namespace has at most sixteen segments and no empty segment

    Scenario: Sixteen namespace segments are accepted
      Given a namespace of 16 valid segments joined by dots
      Then it is a valid namespace prefix

    Scenario: Seventeen namespace segments are rejected
      Given a namespace of 17 valid segments joined by dots
      Then it is not a valid namespace prefix

    Scenario: A namespace with a leading, trailing or doubled dot is rejected
      Given the namespace ".todo"
      Then it is not a valid namespace prefix
      Given the namespace "todo."
      Then it is not a valid namespace prefix
      Given the namespace "todo..title"
      Then it is not a valid namespace prefix

  Rule: A namespaced keyword has exactly one slash and stays within 256 characters

    Scenario: Product shapes are accepted
      Given the keyword "todo/title"
      Then it is a valid namespaced keyword
      Given the keyword "chess.puzzle/id"
      Then it is a valid namespaced keyword
      Given the keyword "room.wire.s2c/welcome"
      Then it is a valid namespaced keyword

    Scenario: A keyword of exactly 256 characters is accepted and one more is rejected
      Given a keyword of 256 characters
      Then it is a valid namespaced keyword
      Given a keyword of 257 characters
      Then it is not a valid namespaced keyword

    Scenario: Whitespace anywhere rejects the keyword
      Given the keyword "todo/title "
      Then it is not a valid namespaced keyword
      Given the keyword "todo/title\n"
      Then it is not a valid namespaced keyword
