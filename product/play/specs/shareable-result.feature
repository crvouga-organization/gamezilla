@domain:play
Feature: Share a result with a friend
  A player can show a friend how a game ended or invite them to try a
  puzzle without giving access to the player's space.

  Rule: Only the player chooses to send a finished result

    Scenario Outline: Share a finished game or puzzle
      Given Alice's device <device> a share sheet
      And Alice finished <activity> with <result>
      When Alice shares the result
      Then <destination> contains "<summary>" and a link to <target>
      And the message omits both players' names, account IDs, ratings and space
      And the link has no tracking parameters

      Examples:
        | activity | result | device  | destination     | summary         | target             |
        | chess    | a win  | has     | the share sheet | I won           | the final position |
        | chess    | a loss | has     | the share sheet | I lost          | the final position |
        | chess    | a draw | has     | the share sheet | Draw            | the final position |
        | a puzzle | a win  | has     | the share sheet | Puzzle solved   | the same puzzle    |
        | chess    | a win  | lacks   | the clipboard   | I won           | the final position |
        | chess    | a loss | lacks   | the clipboard   | I lost          | the final position |
        | chess    | a draw | lacks   | the clipboard   | Draw            | the final position |
        | a puzzle | a win  | lacks   | the clipboard   | Puzzle solved   | the same puzzle    |

    Scenario: Watchers cannot claim a win
      Given Bob watched Alice win a game
      When Bob views the result
      Then Bob has no action to share Alice's win as his own

  Rule: A newcomer can play without joining the sender's space

    Scenario: Open a game result for the first time
      Given Alice has shared the result of a game she won
      And Bob has never used the app
      When Bob opens Alice's game result link
      Then Bob sees the final board and can start a game of his own

    Scenario: Open a puzzle result for the first time
      Given Alice has shared the result of a puzzle she solved
      And Bob has never used the app
      When Bob opens Alice's puzzle result link
      Then Bob can try the same puzzle without seeing Alice's solution

    Scenario: An invalid position cannot open a board
      Given someone changed the position in the result link to invalid text
      When Bob opens the result link
      Then Bob sees that the link is unavailable and can go home
