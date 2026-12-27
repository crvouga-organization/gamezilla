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
    runtime[test-runtime-shared: clock, scheduler, decisions] --> scenario[deterministic-scenario: targets, invariants, faults, replays]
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

A target owns commands, invariants, faults and starting points. A scenario records the seed, commands and scheduling decisions. Exploration audits replay. Only `exploratory-findings-server` writes findings to GitHub. It never loads a target.

### Examples

Open the same target for examples, exploration and regression. Use [scriptLifecycle](../platform/testing/deterministic-scenario-shared/src/script-lifecycle.ts), `apply` for changes and `read` for observations. Polls record time advances. Use `pool: false` for commands requiring authored setup. They replay but aren't sampled.

[Feedback](../product/feedback/feedback-harness/src/feedback-target.ts) checks for duplicate deliveries after every action. Proven rules apply across drivers. Provisional rules cannot fail examples. See `outcome.unsupported` for skipped checks. Then assertions precede recovery. After recovery the engine checks `step` and `settled`, then `closed` after disposal.

Replay failure JSON with `scenario replay`. The [sign-in tests](../platform/sign-in/sign-in-harness/tests/sign-in-execution.test.ts) also seed exploration from examples. Live features still require their hosts.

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

Every scenario package keeps a `catalog.json`: its targets with their commands, invariants, faults and regression cases. `product/developer-tools/scenario-catalog-harness` checks that together they cover the product. A pull request cannot shrink them by accident:

- A catalog must equal the code (`bun run --silent scenario record [group]` writes it).
- A command, fault, invariant, target or fidelity that disappears needs an entry in `retired.json` with a reason.
- Every game rules package, every test system, every command of the product (`defineMutation`) and every infrastructure boundary (`"scenarioBoundary": true`) needs a target that explores it or a line in `participation.json`: which target does, or why none can and which test checks it instead.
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
| `exploratory-testing.yml` | Every 2 hours | plan → explore on 4 runners → compare with a real stack once a day → merge → file findings |
| `regression-testing.yml` | Push to `main` (cancels superseded pushes), every 2 hours | Replays every case and every open finding on `main`, then marks findings fixed or returned |
| `monitors.yml` (`exploratory-health`) | Every 2 hours | Checks the limits below from outside and restarts a stopped chain |
| `monitors.yml` (`ci-reconcile`) | Every Monitors run | Starts Exploratory Testing again when GitHub missed the schedule and none has started for 3 hours |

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

1. **Reproduce it**: `bun run --silent exploratory replay --issue <N>`. It prints the timeline and the broken contract. A scenario that passes in a fresh process is played a second time in the same process, because parts that load on first use can hide a failure. If it passes on `main`, try `--original`.
2. **Decide whose defect it is.** Read the contract and the file it rests on. When the invariant, the generator or the simulation is wrong, say so with evidence: `bun run --silent exploratory classify --issue <N> --finding <kind> --reason "<why>" --basis <file>`. Then fix that part.
3. **Fix the cause** in the smallest way, with a normal test near the code.
4. **Keep the scenario**: `bun run --silent regression promote --issue <N> --id <short-name>`. It writes the case and the catalog; the case registers itself as a known bug. The case must fail without the fix.
5. **Look around**: `bun run --silent exploratory run --target <id> --minutes 3`.
6. Write `Fixes #<N>` in the pull request. Nothing else is needed: after the merge the evidence from `main` closes the matter.

Not a fix: deleting or weakening an invariant, dropping a scenario, a command or a fault, adding a retry around the symptom, changing how recordings are read, or marking it `false-positive` without a contract that says so. The gates above block most of these.

## Extending it

- **Opponent searches** in `matches/search` renew the current space’s search from its connected phone. Exercise lost answers, offline phones, late renewals and a final opponent arriving at expiry. The search invariant rejects a match after expiry. The four-seat regression in `game-matchmaking-shared/tests/monitor-search.test.ts` also covers stopped and ended spaces, duplicate departures, and departures after pairing.
- **A new game** takes part as soon as it is registered: table rules, matched play, live play and puzzles get their targets from the registry. Add an independent referee for its rules next to the others in `turn-game-scenarios-harness`, `arcade-scenarios-harness` or `puzzle-scenarios-harness`; never call the production rules to judge themselves.
- **A new target**: `systemTarget` (commands on a running system) or `propertyTarget` (one generated input) in the scenario package of its area, exported from `src/targets.ts`. Reuse the actions and reads of the harness package. Then `scenario record`. A new scenario package also needs its line in `scenario-groups.ts` and a `regression.test.ts` that hands its own folder to `regressionSuite`.
- **An invariant**: `contract` in the words of the product, `basis`, `severity`, and `timing`: `step` for always, `settled` for after recovery. Throw `BrokenContract(claim, evidence)`; only the claim enters the fingerprint. Prove that it can fail: add a planted defect to the package's `*-defects.ts`.
- **A fault**: name the contract of the real infrastructure that allows it, its boundary and its level (`ordinary`, `harsh`, `extreme`). A fault that production cannot have finds defects that do not exist.
- **Randomness and time** come from the target's session. Anything else shows up as `nondeterminism`.

## Health

The health workflow fails, and a red run becomes an issue for the factory, when one of these is broken:

| Sign | Limit |
|---|---|
| Last successful exploration, regression run, comparison with real browsers | 5 hours, 6 hours, 48 hours |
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
bun run --silent exploratory detection --mutant quoridor-shared/land-on-occupied-pawn --findings found.json
GITHUB_REPOSITORY=<owner/name> bun product/developer-tools/exploratory-findings-server/scripts/exploratory-findings.ts file found.json --self-test
```

## What it cannot show

- It proves nothing about what no target does. The catalog lists what is explored; `participation.json` lists what is not.
- Simulated databases follow the documented isolation of PostgreSQL and SQLite, not every detail of a real server. Contract tests of the adapters run against the real engines.
- Order is explored at every `await`, timer and message. Interleavings inside one synchronous function do not exist in JavaScript and are not tried.
- Layout, real network stacks, operating systems of phones and third-party services are outside. `localhost` covers the browser and the sockets for a few scenarios a day.
- A bounded search that finds nothing is not a proof. The report shows how much was tried.
