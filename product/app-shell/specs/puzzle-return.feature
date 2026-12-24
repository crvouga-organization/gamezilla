@domain:app-shell
Feature: Continue a chess puzzle or inspect its result
  A solver needs an honest record of attempts and a way to practise without accidentally consuming another rated start.

  Rule: The chosen puzzle, allowance and outcome are preserved when the solver moves to another part of the app

    Scenario: Returning to a puzzle observes the saved wrong-move result
      When a host leaves a wrong move to check their profile and reopens chess puzzles in the same space
      Then the same puzzle still shows the wrong move

    Scenario: Hints, wrong moves and review keep one attempt
      When after a wrong move a solver retries, asks for both hints and revisits the opening position before solving
      Then the solver finishes the same puzzle with one rated start and keeps the original failure

    Scenario: Signing in lifts the guest puzzle limit
      When a guest solves their twentieth puzzle of the day, asks for another and signs in at the limit
      Then the account can play another puzzle immediately

    Scenario: A watched board catches up then its space stops
      When a spectator disconnects during a puzzle, catches up with the host’s move and sees the host stop the space
      Then the spectator can return to the lobby from the stopped space

    Scenario: Preview and save a puzzle feed then keep playing
      When Alice previews the highest rating offset, tries to go higher, then saves an offset of 50 points
      Then Alice can continue playing and the feed retains the 50 point offset

    Scenario: A shared puzzle opens in practice without another rated start
      When a guest returns to solved puzzle 01Xbe through a shared link
      Then the guest can practise 01Xbe without spending another rated start

    Scenario: Puzzle results remain reviewable
      When a solver opens their solved puzzle from the game log and steps through the recorded moves
      Then the game log still shows the same solved result and rating change
