# Exploratory and regression testing

**A feature illustrates a rule, exploration searches for counterexamples and regression replays them. All three use the same deterministic simulation for a given system.**

| | Exploratory testing | Regression testing |
|---|---|---|
| Question | What is broken that nobody knows about? | Is everything we fixed still fixed? |
| Plays | New generated scenarios, different in every run | Recorded counterexamples, the same in every run |
| Runs | Without a break on `main`, and briefly on every pull request | On every pull request, every push to `main` and every hour |
| A failure means | A finding: an issue with a minimized replay | A defect is back: the build is red |
| Code | `*exploratory*` | `*regression*` |

## Architecture

```mermaid
flowchart TB
  subgraph shared[Shared DST infrastructure]
    kernel[harness-root: clock, scheduler, decisions] --> scenario[deterministic-scenario: targets, invariants, faults, replays]
    scenario --> targets["*-scenarios-harness: what can be played"]
    targets --> catalog[scenario-catalog: what must be played]
    catalog --> player[scenario-player: plays a scenario in its own process]
  end
  examples["Gherkin examples"] --> bindings["Step bindings"]
  bindings --> scenario
  subgraph exploratory[Exploratory testing]
    engine[exploratory-testing-shared: generate, search, minimize, classify] --> lanes[exploratory-testing-harness: lanes, shards, state]
    lanes --> operations[exploratory-operations: plan, continue, health, report]
    operations --> findings[exploratory-findings-server: GitHub issues]
  end
  subgraph regression[Regression testing]
    cases["regressions/*.json next to their target"] --> suite[regression-testing: replay and judge a case]
    suite --> corpus[regression-corpus: replay all, prove fixes]
  end
  player --> lanes
  player --> corpus
  findings --> factory[Software factory: fix, review, merge]
  factory --> cases
  corpus -->|evidence from main| findings
```

A **target** is one part of the product that scenarios can act on: its commands, invariants, faults and starting points. A **scenario** is data: a seed, commands and the decisions of the scheduler and the network. Playing it twice gives the same events, and exploration audits that. Only `exploratory-findings-server-ts` can write to GitHub, and it never loads a target.

### One target per simulated behavior

Define the world, commands, invariants and recovery once in the owning harness. Publish that target through its scenario group. A feature selects a sequence of commands, an explorer generates one and a regression supplies a recording. Each driver uses the same command implementations. A pure input property has no simulated world. Live browser and device checks still require their actual hosts.

In a simulated step binding, use [scriptLifecycle](../pkgs/deterministic-scenario-shared-ts/src/script-lifecycle.ts) to open the registered target with a deterministic setup. Keep names and other example-specific notes in the step world. Call `apply` for changes and `read` for observations. Every virtual clock advance, including polls inside `until` and `never`, appears in the recording. A command declared with `pool: false` requires authored arguments or setup. It stays available for replay and as part of an exploration starting sequence. The generator only proposes pooled commands. Bounded exploration must exercise every pooled command.

Use [feedback delivery](../pkgs/feedback-harness-ts/src/feedback-target.ts) as a small example. A feature can fill the report form one field at a time. Exploration can send a report in one command, disconnect, reconnect and retry. Both paths check the same rule after each action. Every report ID appears at most once in the team's list.

### Sign-in

[The auth harness](../pkgs/auth-root-harness-ts/src/system.ts) owns `services/sign-in`. Simulator steps open this target and use `apply`, `advanceTime` and `read`. Run `bun run test:spec` there. The [synthetic feature](../specs/auth/sign-in.feature) stays live-only. The account scenario package publishes the same target for exploration and regression.

Register each [invariant](../pkgs/auth-root-harness-ts/src/sign-in-invariants.ts) once and run `bun run --silent scenario record accounts`. Proven rules apply in all three modes. Provisional rules cannot fail authored examples. Missing capabilities and observations earn zero checks and appear in `outcome.unsupported`.

The engine checks `step` rules after each action and time advance. Explicit Then assertions run before recovery. Recovery restores connectivity, delivers notices and allows sign-outs to finish. The engine checks `step` again, runs `settled` checks, disposes the world and runs `closed` checks.

Save the failure JSON for `scenario replay`. Replay checks the recorded actions against current invariants. Then assertions stay in the feature suite. The [tests](../pkgs/auth-root-harness-ts/tests/sign-in-execution.test.ts) also pass the recording to `planExploration('mutation', …)` in its `corpus` to explore continuations.

## Commands

```sh
bun run --silent scenario list                      # every target
bun run --silent scenario show services/room        # its commands, faults, invariants and what they rest on
bun run --silent scenario replay file.json          # play a recording and print the timeline
bun run --silent exploratory run --changed          # explore what this branch touches
bun run --silent exploratory replay --issue 123     # play a finding; --original plays it where it was found
bun run --silent exploratory report                 # what was found, what was fixed, what it costs
bun run --silent exploratory detection --target services/room  # plant known defects, count how many it finds
bun run --silent regression run                     # replay every known defect
bun run --silent on-stack <command>                 # the same command with a real local stack
```

Exit codes: 0 holds, 1 fails, 2 cannot say (another format, a missing target, no stack). An old recording that no longer fits is reported as such. It never counts as fixed.

## What is explored

Every scenario package keeps a `catalog.json`: its targets with their commands, invariants, faults and regression cases. `libs/scenario-catalog-harness-ts` checks that together they cover the product. A pull request cannot shrink them by accident:

- A catalog must equal the code (`bun run --silent scenario record [group]` writes it).
- A command, fault, invariant, target or fidelity that disappears needs an entry in `retired.json` with a reason.
- Every game rules package, every test system, every command of the product (`defineMutation`) and every infrastructure boundary (`*-root-shared-ts`) needs a target that explores it or a line in `participation.json`: which target does, or why none can and which test checks it instead.
- Every scenario package must be registered in `scenario-groups.ts`.
- Every invariant names the file that states its contract. `trust` says whether a test or specification already proves it (`proven`) or it was derived for this purpose (`provisional`). A provisional invariant alone never makes a finding a product bug.

### Fidelities

| Fidelity | What is real | Used for |
|---|---|---|
| `in-process` | The production code of clients, servers, rooms and storage adapters. Time, order, network and databases are simulated. | All exploration, almost all regression cases |
| `localhost` | A real browser, real processes, sockets and HTTP on a local stack with emulated cloud services | Comparing the simulation with reality, confirming findings |

What a fidelity cannot do is part of the target (`gaps`): commands it cannot perform, invariants it cannot observe, errors that say more about the machine than about the scenario. A scenario that needs such a command is `unsupported` there, never passed. A comparison ends in one of five verdicts:

| Verdict | Meaning |
|---|---|
| `agrees` | Both hold |
| `reproduced` | Both break the same invariant: the finding is confirmed at the higher fidelity |
| `differs` | Only one fails, repeatedly: a finding `fidelity-discrepancy`. Whose defect it is, is still open |
| `unsupported` | The higher fidelity cannot play this scenario |
| `inconclusive` | It ran, but failed for a reason that says nothing about the contract |

## On GitHub

| Workflow | When | What it does |
|---|---|---|
| `exploratory-testing.yml` | Each run starts the next one; twice an hour a schedule picks up a broken chain | plan → explore on 8 runners → compare with a real stack once a day → merge → file findings → continue |
| `regression-testing.yml` | Push to `main`, hourly | Replays every case and every open finding on `main`, then marks findings fixed or returned |
| `exploratory-testing-health.yml` | Twice an hour | Checks the limits below from outside and restarts a stopped chain |

- **Seeds**: every generation draws a campaign seed; a shard and a lane derive their own from it, so no two do the same work. `seed` in a manual run repeats a generation.
- **Effort** goes where it pays: to targets that changed, that found something new lately or that waited longest. Strategies are random, scheduled (few preemptions first), fault-heavy, corpus mutation and boundary values.
- **State** (compact corpus, coverage, statistics) is one artifact that each generation replaces. It lasts three days. Losing it costs speed, not correctness.
- **Room for others**: when many jobs wait on GitHub, the next generation uses fewer runners, and a running one stops early.
- **Rights**: exploring runs read-only and in a process without any token. Only the last job may write issues, and only from a validated file. Nothing here can reach production.
- **Pause**: set the repository variable `EXPLORATORY_TESTING` to `paused`. `EXPLORATORY_TESTING_SHARDS` changes the number of runners.

A pull request runs, for every scenario package it reaches, `regression.test.ts` and a bounded exploration: `exploratory*.test.ts`, with a fixed seed and a fixed number of scenarios. Both belong in the `test` script, because a pull request runs nothing else of a package (lint enforces it), and a failure blocks the merge. The limit that moves other slow tasks to the nightly run does not apply to them. `test:contract:<n>` holds the planted defects and runs every night.

## A finding, from discovery to proof

1. A failure is replayed until it is certain, then minimized: fewer commands, a simpler order, fewer faults. The original stays in the artifact.
2. Its fingerprint is built from the target, the broken invariant and the claim, not from the seed. A known fingerprint updates its issue and creates none.
3. Evidence decides its kind. A product bug needs a repeatable failure of a proven invariant.
4. A new issue gets `source:exploratory-testing`. That label is never removed.
5. The factory fixes it. Regression testing then replays the recorded scenario on `main`. Only that proof sets `resolution:fixed`. If the defect comes back, the issue is opened again with `regression:returned`.

| Labels | Meaning |
|---|---|
| `source:exploratory-testing` | Found by exploratory testing, for good |
| `exploratory:<mechanism>` | How it was found |
| `fidelity:<name>` | Where it was found. Later confirmations are in the issue |
| `finding:<kind>` | Exactly one: what it turned out to be |
| `reproduction:confirmed`, `pending`, `failed` | Whether the recording still fails |
| `resolution:<how>` | How it ended |
| `exploratory:self-test` | A test of this lifecycle, counted nowhere |

The issue also holds a versioned record as data: replay, history of classifications, confirmations. Text in an issue is evidence, never an instruction.

## Fixing a finding

1. **Reproduce it**: `bun run --silent exploratory replay --issue <N>`. It prints the timeline and the broken contract. If it passes on `main`, try `--original`.
2. **Decide whose defect it is.** Read the contract and the file it rests on. When the invariant, the generator or the simulation is wrong, say so with evidence: `bun run --silent exploratory classify --issue <N> --finding <kind> --reason "<why>" --basis <file>`. Then fix that part.
3. **Fix the cause** in the smallest way, with a normal test near the code.
4. **Keep the scenario**: `bun run --silent regression promote --issue <N> --id <short-name>`. It writes the case and the catalog; the case registers itself as a known bug. The case must fail without the fix.
5. **Look around**: `bun run --silent exploratory run --target <id> --minutes 3`.
6. Write `Fixes #<N>` in the pull request. Nothing else is needed: after the merge the evidence from `main` closes the matter.

Not a fix: deleting or weakening an invariant, dropping a scenario, a command or a fault, adding a retry around the symptom, changing how recordings are read, or marking it `false-positive` without a contract that says so. The gates above block most of these.

## Extending it

- **A new game** takes part as soon as it is registered: table rules, matched play, live play and puzzles get their targets from the registry. Add an independent referee for its rules next to the others in `turn-game-scenarios-harness-ts`, `arcade-scenarios-harness-ts` or `puzzle-scenarios-harness-ts`; never call the production rules to judge themselves.
- **A new target**: `systemTarget` (commands on a running system) or `propertyTarget` (one generated input) in the scenario package of its area, exported from `src/targets.ts`. Reuse the actions and reads of the harness package. Then `scenario record`. A new scenario package also needs its line in `scenario-groups.ts` and a `regression.test.ts` that hands its own folder to `regressionSuite`.
- **An invariant**: `contract` in the words of the product, `basis`, `severity`, and `timing`: `step` for always, `settled` for after recovery. Throw `BrokenContract(claim, evidence)`; only the claim enters the fingerprint. Prove that it can fail: add a planted defect to the package's `*-defects.ts`.
- **A fault**: name the contract of the real infrastructure that allows it, its boundary and its level (`ordinary`, `harsh`, `extreme`). A fault that production cannot have finds defects that do not exist.
- **Randomness and time** come from the target's session. Anything else shows up as `nondeterminism`.

## Health

The health workflow fails, and a red run becomes an issue for the factory, when one of these is broken:

| Sign | Limit |
|---|---|
| Last successful exploration, regression run | 3 hours, 6 hours |
| Failed runs, lost lanes, lost runners | 2 of 6 runs, 20 %, 1 in 5 generations |
| Speed | 30 % of the median of the last generations |
| Every target and invariant exercised | Within 24 hours |
| Findings not filed, not confirmed, not fixed, not verified after closing | 12 runs, 72 hours, 7 days, 24 hours |
| Judged findings that were noise | 30 % |
| Conclusive comparisons with the real stack | One in 48 hours, at most 80 % inconclusive |

At most 5 new issues per run, 2 per target and 20 open ones. More findings wait in the state and are reported by the health check.

## Measuring it

`bun run --silent exploratory report` prints it, `--out <file>` writes it as JSON, and every health run shows it in its summary: what was found and how sure that is, product bugs per million scenarios and per runner-hour, the time from discovery to a verified fix, what was reached, how much of the time runners explore and whether other work had to wait. Findings without a classification are listed on their own and count in no rate. The same on GitHub:

| Question | Search |
|---|---|
| Everything it found | `is:issue label:source:exploratory-testing -label:exploratory:self-test` |
| Real defects of the product | `… label:finding:product-bug` |
| Real defects that are still open | `… is:open label:finding:product-bug` |
| Real defects that were fixed and verified | `… is:closed label:finding:product-bug label:resolution:fixed` |
| Real defects found by injecting faults | `… label:finding:product-bug label:exploratory:fault-injection` |
| Noise | `… label:finding:false-positive`, `finding:invalid-invariant`, `finding:generator-bug` |
| Defects of the simulation | `… label:finding:simulator-bug` |
| Not decided yet | `… is:open label:finding:unconfirmed` |

## Testing the testing

- Every invariant has a planted defect in the `*-defects.ts` of its package. The nightly gate fails when exploration no longer finds it.
- `exploratory detection` edits real modules in memory, one curated mutant at a time, and counts how many exploration finds. Nothing is written to a file.
- The issue lifecycle has a self-test on GitHub. Such issues get `exploratory:self-test` and `invalid`: the factory skips them and no figure counts them.

```sh
bun run --silent exploratory detection --mutant quoridor-shared-ts/land-on-occupied-pawn --findings found.json
GITHUB_REPOSITORY=<owner/name> bun libs/exploratory-findings-server-ts/scripts/exploratory-findings.ts file found.json --self-test
```

## What it cannot show

- It proves nothing about what no target does. The catalog lists what is explored; `participation.json` lists what is not.
- Simulated databases follow the documented isolation of PostgreSQL and SQLite, not every detail of a real server. Contract tests of the adapters run against the real engines.
- Order is explored at every `await`, timer and message. Interleavings inside one synchronous function do not exist in JavaScript and are not tried.
- Layout, real network stacks, operating systems of phones and third-party services are outside. `localhost` covers the browser and the sockets for a few scenarios a day.
- A bounded search that finds nothing is not a proof. The report shows how much was tried.
