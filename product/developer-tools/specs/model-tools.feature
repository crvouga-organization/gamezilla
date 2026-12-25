@domain:developer-tools
Feature: Investigating a test world and checking a release
  The team needs to revisit an investigation without confusing devices, questions or editions.

  Rule: Only compatible checkpoints, the selected question and current release evidence can supply a result

    Scenario: Test worlds and checkpoints keep independent devices
      When the team saves Alice and Bob’s apps, changes Alice’s app and tries an incompatible checkpoint before restoring the saved one
      Then the incompatible checkpoint is unavailable, both saved apps return and Bob’s device is selected

    Scenario: A notebook copy waits for its own answer
      When the team duplicates a broken question on Alice’s device, runs the copy, corrects it to ask about spaces and retries
      Then the corrected copy answers independently and the original question is unchanged

    Scenario: A release refusal cannot be cleared by old evidence
      When the team checks this edition using the previous edition’s pass and then supplies current automated evidence
      Then the earlier pass is refused and only the new evidence permits this edition
