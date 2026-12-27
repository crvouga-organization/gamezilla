# Exploratory and regression testing

**Examples illustrate rules, exploration finds counterexamples and regression replays them in the same deterministic simulation.**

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

A target owns commands, invariants, faults and starting points. Scenarios record seeds, commands and decisions. Only `exploratory-findings-server` files issues. It never loads targets.

### Examples

Open the same target for examples, exploration and regression. Use [scriptLifecycle](../platform/testing/deterministic-scenario-shared/src/script-lifecycle.ts), `apply` for changes and `read` for observations. Polls record time advances. Use `pool: false` for commands requiring authored setup. They replay but aren't sampled.

[Feedback](../product/feedback/feedback-harness/src/feedback-target.ts) checks for duplicates after every action. After recovery it matches all accepted descriptions against received issues, including repeated text. Proven rules apply across drivers. Provisional rules cannot fail examples. See `outcome.unsupported` for skipped checks. Then assertions precede recovery. After recovery the engine checks `step` and `settled`, then `closed` after disposal.

Replay failure JSON with `scenario replay`. The [sign-in tests](../platform/sign-in/sign-in-harness/tests/sign-in-execution.test.ts) also seed exploration from examples. Live features still require their hosts.

## Commands

```sh
bun run --silent scenario list
bun run --silent scenario inventory            # JSON of rules, evidence, targets, faults and gaps
bun run --silent scenario show services/room   # commands, faults, invariants and evidence
bun run --silent scenario losses --since HEAD
bun run --silent scenario replay file.json     # recording and timeline
bun run --silent exploratory run --changed
bun run --silent exploratory sweep --replay file.json [--limit 500] [--fault action|network] [--pairs] [--races] [--require-fired]
bun run --silent exploratory replay --issue 123 # --original uses the discovery revision
bun run --silent exploratory report
bun run --silent exploratory detection --target services/room
bun run --silent regression run
bun run --silent on-stack <command>            # use a real local stack
bun run --cwd product/app-shell/command-scenarios-harness test:exploratory
```

Exit codes are 0 for pass, 1 for failure and 2 for incompatibility or a missing target or stack. Incompatible replays never count as fixed.

## What is explored

Register packages in `scenario-groups.ts`. Keep `catalog.json` in sync with `bun run --silent scenario record [group]`.

- Record removals, proof downgrades and changes to fault kind, boundary or level in `retired.json`. Shared actions use `appliesTo` for variants.
- Cover game rules, test systems, mutations (`defineMutation`) and boundaries (`"scenarioBoundary": true`). In `participation.json`, cite a reason and test for exclusions, including targets with neither faults nor network profiles (`withoutFaults`).
- Each target needs a proven invariant. To promote a rule, cite an independent test or spec in `basis` and check a planted defect and its corrected replay. Provisional rules alone cannot establish a product bug.

### Exercising faults

Bounded tests and daily checks require a confirmed sweep and ordinary work after each fault. Injections and systematic search share a replay budget. Search rotates across commands, including late races, and interleaves single and paired reorderings.

Campaign lanes branch from compatible in-process regressions near the last command or at an earlier cut. Novel passing reorderings join the corpus. Mutations replay saved task and network decisions through the retained commands, then sample and record new decisions.

In app journeys, `faultProbeSteps` shortens only targeted probes with eligible sites in the prefix. Walks, recovery checks and systematic sweeps run in full.

`sweep` varies one observed action or delivery. `--pairs` adds a later fault, including on a retry. `--races` changes one contested task order after injection. See `confirmedPairs` and `confirmedRaces` for retained effects. Exit 1 reports failures. Exit 2 means no candidates or a truncated search. With `--require-fired`, skips, unconfirmed effects and empty requested modes also exit 2. Exit 0 covers only this recording.

Register each fault via `watchFaults`. Use `directFaults` for observable state changes and `createFaultSlot` for deferred failures. Count eligible calls and confirm the arguments at consumption. Coverage tracks the monitor (`watch`), site (`site`), effect (`fired`) and targeted replay (`swept`). Arming alone earns no effect credit.

The [command matrix](../product/app-shell/command-scenarios-harness/tests/fault-matrix.ts) checks every mutation under duplicates, lost commit answers, refused commits, deadlocks and worker stops. Other targets cover truncated saves and logs, restarts, races and SQL failures.

### Fidelities

| Fidelity | What is real | Used for |
|---|---|---|
| `in-process` | The production code of clients, servers, rooms and storage adapters. Time, order, network and databases are simulated. | All exploration, almost all regression cases |
| `localhost` | A real browser, real processes, sockets and HTTP on a local stack with emulated cloud services | Comparing the simulation with reality, confirming findings |

Targets declare unsupported actions, observations and environmental noise in `gaps`. A missing capability makes a scenario unsupported.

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

- Use `seed` to repeat a generation, including shard and lane seeds.
- Prioritize changed, novel or neglected targets.
- Each generation replaces the corpus, coverage and statistics artifact. It expires after three days.
- Long GitHub queues reduce runner use and stop active generations early.
- Exploration runs read-only without tokens or production access. Only the last job can write issues, from a validated file.
- **Pause**: set the repository variable `EXPLORATORY_TESTING` to `paused`. `EXPLORATORY_TESTING_SHARDS` changes the number of runners.

Each affected package must run `regression.test.ts` and fixed-seed, bounded `exploratory*.test.ts` in its pull-request `test` script. Both block merging regardless of runtime. Planted defects run nightly in `test:contract:<n>`.

## A finding, from discovery to proof

1. Replay and minimize the failure. Compare scheduler choices and network sends with the recording. Keep the original in the artifact.
2. The target, invariant and claim identify the failure. A known fingerprint updates its existing issue.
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

1. **Reproduce it**: `bun run --silent exploratory replay --issue <N>`. It prints the timeline and the broken contract. A passing replay runs again in the same process to catch first-use differences. If it passes on `main`, try `--original`.
2. **Decide whose defect it is.** Read the contract and the file it rests on. When the invariant, the generator or the simulation is wrong, say so with evidence: `bun run --silent exploratory classify --issue <N> --finding <kind> --reason "<why>" --basis <file>`. Then fix that part.
3. **Fix the cause** in the smallest way, with a normal test near the code.
4. **Keep the scenario**: `bun run --silent regression promote --issue <N> --id <short-name>`. It writes the case and the catalog; the case registers itself as a known bug. The case must fail without the fix.
5. **Look around**: `bun run --silent exploratory run --target <id> --minutes 3`.
6. Write `Fixes #<N>` in the pull request. Nothing else is needed: after the merge the evidence from `main` closes the matter.

Not a fix: deleting or weakening an invariant, dropping a scenario, a command or a fault, adding a retry around the symptom, changing how recordings are read, or marking it `false-positive` without a contract that says so. The gates above block most of these.

## Extending it

- **A new game** joins table, match, live and puzzle exploration on registration. Add an independent referee in `turn-game-scenarios-harness`, `arcade-scenarios-harness` or `puzzle-scenarios-harness`. Never use production rules to judge themselves.
- **A new target** uses `systemTarget` for commands or `propertyTarget` for one input. Reuse harness actions and reads, export from `src/targets.ts` and run `scenario record`. Register new packages in `scenario-groups.ts` and pass their folder to `regressionSuite` in `regression.test.ts`.
- **An invariant**: `contract` in the words of the product, `basis`, `severity`, and `timing`: `step` for always, `settled` for after recovery. Throw `BrokenContract(claim, evidence)`; only the claim enters the fingerprint. Prove that it can fail: add a planted defect to the package's `*-defects.ts`.
- **A fault**: name the contract of the real infrastructure that allows it, its boundary and its level (`ordinary`, `harsh`, `extreme`). A fault that production cannot have finds defects that do not exist.
- **Randomness and time** come from the target's session. Anything else shows up as `nondeterminism`.

## Health

Breaching a limit fails the health workflow and opens a factory issue.

| Sign | Limit |
|---|---|
| Last successful exploration, regression run, comparison with real browsers | 5 hours, 6 hours, 48 hours |
| Failed runs, lost lanes, lost runners | 2 of 6 runs, 20 %, 1 in 5 generations |
| Speed | 30 % of the median of the last generations |
| Every target and invariant exercised, every fault swept and followed by work | Within 24 hours |
| Findings not filed, not confirmed, not fixed, not verified after closing | 12 runs, 72 hours, 7 days, 24 hours |
| Judged findings that were noise | 30 % |
| Conclusive comparisons with the real stack | One in 48 hours, at most 80 % inconclusive |

At most 5 new issues per run, 2 per target and 20 open ones. More findings wait in the state and are reported by the health check.

## Measuring it

Health summaries and `bun run --silent exploratory report` show coverage, confidence, bugs per million scenarios and runner-hour, time to verified fix and runner use. Unclassified findings are listed separately and excluded from rates. Add `--out <file>` for JSON with all fault gaps.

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
