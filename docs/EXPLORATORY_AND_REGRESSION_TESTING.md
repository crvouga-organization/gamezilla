# Exploratory and regression testing

Exploration generates deterministic scenarios and minimizes failures. Regressions replay counterexamples and report recurrences. [Making bugs findable](MAKING_BUGS_FINDABLE.md) explains aim, injection and rules.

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
  findings -->|reproduced scenarios| cases
  corpus -->|evidence from main| findings
```

Targets own commands, invariants, faults and starting points. Recordings preserve seeds, commands and decisions. Only `exploratory-findings-server` files issues. It never loads targets.

### Examples

Share targets across examples, exploration and regression. Use [scriptLifecycle](../platform/testing/deterministic-scenario-shared/src/script-lifecycle.ts), `apply` and `read`. Polls record time advances. Commands with `pool: false` replay but require authored setup.

[Feedback](../product/feedback/feedback-harness/src/feedback-target.ts) checks duplicates per action and accepted descriptions after recovery. Gherkin `Then` assertions run before recovery. Check `step` and `settled` after recovery and `closed` after disposal. Proven rules apply across drivers. Provisional rules cannot fail examples. See `outcome.unsupported` for skips.

[Sign-in](../platform/sign-in/sign-in-harness/tests/sign-in-execution.test.ts) seeds exploration from examples. Live features require hosts.

## Commands

```sh
bun run --silent scenario list
bun run --silent scenario inventory            # JSON of rules, evidence, targets, faults and gaps
bun run --silent scenario show services/room   # commands, faults, invariants and evidence
bun run --silent scenario losses --since HEAD
bun run --silent scenario replay file.json     # recording and timeline
bun run --silent exploratory run --changed
bun run --silent exploratory sweep --replay file.json [--limit 500] [--fault action|network] [--phase phase] [--pairs] [--then-fault action|network] [--then-phase phase] [--races] [--deadlines] [--require-fired]
bun run --silent exploratory replay --issue 123 # --original uses the discovery revision
bun run --silent exploratory report
bun run --silent exploratory detection --target services/room
bun run --silent regression run
bun run --silent on-stack <command>            # use a real local stack
bun run --cwd product/app-shell/command-scenarios-harness test:exploratory
```

Exit 0 passes, 1 fails, 2 means incompatible or missing target or stack. Incompatible replays never count as fixed.

## What is explored

Register packages in `scenario-groups.ts`. Keep `catalog.json` in sync with `bun run --silent scenario record [group]`.

- Record removals, proof downgrades and changes to fault kind, boundary or level in `retired.json`. Shared actions use `appliesTo` for variants.
- Cover game rules, test systems, mutations (`defineMutation`) and boundaries (`"scenarioBoundary": true`). In `participation.json`, cite a reason and test for exclusions, including targets with neither faults nor network profiles (`withoutFaults`).
- Every target needs a proven invariant. Fault actions or network profiles require a proven `settled` check against independent evidence after recovery. Try the next legal operation when possible. Only proven rules can establish product bugs.
- Lift network faults in recovery with `network.restore(healthy)`.

### Exercising faults

Use `watchFaults`, `directFaults` (observable changes) and `createFaultSlot` (deferred failures). Track `watch`, `site`, `fired` and targeted replay (`swept`). Arming is insufficient. For `recovered`, fire the intended fault and pass every proven settled check in that run. Bounded and daily checks require recovery per action and phase. Network profiles must alter a workload message (`swept:network`, `recovered:network`).

Record `phase` at offer and effect. Check step, arguments and `byPhase` in sweep JSON. The [command matrix](../product/app-shell/command-scenarios-harness/tests/fault-matrix.test.ts) covers `before-commit`, `after-commit`, `before-ack`, `retry` and `recovery`. Stop a retry in `commands/everybody` with

```sh
bun run --silent exploratory sweep --replay file.json --fault nextCommitIsRefused --then-fault nextWorkerStops --then-phase retry --require-fired
```

Use `--pairs` (same filters) or `--then-fault` / `--then-phase`, `--races` for competing orders and `--deadlines` to interrupt the first fault’s timer. `confirmedTimedPairs` counts pairs keeping both effects and a live deadline. Exit 1 means failure, 2 empty or truncated search. With `--require-fired`, skips, missing effects or recovery checks and empty modes also exit 2.

In process, `elapse` shares the fault and ordering budget. Insert or replace one wait before work or settlement within `elapse.minMs` to `elapse.maxMs`. Skip cancelled timers and duplicate waits. Round fractional deadlines both ways. Try integers at ±1 and exactly, like [refusing e2–e4](../product/game-catalog/game-scenarios-harness/tests/exploratory-0.test.ts) at 149/150/151 ms.

Branch early or late from in-process regressions. Keep new passing orders and prefix decisions. Resample tails. In apps `faultProbeSteps` shortens only targeted probes with eligible prefix sites.

Assert offline, open **Send feedback** and reconnect. Check for one automatic issue. On iOS, queue work after a failed `BEGIN`.

Run `bun run experience:coverage --policy full`.

- Delay location past 15 s. Save waits. Check denial message.
- Fail screenshot refresh in markup. Keep draft, omit stale images.
- Hide a game before a cue. No sound or vibration.
- Reject SQL copy. Cue only on retry success.
- Retry a broken Lichess import. No duplicates.
- Drop a move reply at `before-ack`. Reconnect on the same board, apply once. Refuse search, check retry.
- Fill storage at probe or migration. Keep unsent rows across worker errors. Deny files, check exit warnings.
- Pause timers, freeze and resume two tabs. Close the owner, check takeover.
- Return 503, discard or stall updates and crash reloads. Retry at 15 s. Dismiss, then activate late without reload.
- Jump ±30 s mid-turn, check server correction. Return after 183 days, pruning and an upgrade, sync once.

### Fidelities

| Fidelity | What is real | Used for |
|---|---|---|
| `in-process` | Production clients, servers, rooms and adapters with simulated time, order, network and databases | All exploration and most regressions |
| `localhost` | Browser, processes, sockets and HTTP with emulated cloud services | Check simulations and confirm findings |

[SQLite replays](../platform/sql/sql-client-contract-harness/tests/sqlite-replay.test.ts) compare emulated and native SQLite on overlap, delivery takeover and SQL faults during retries. Reopen a file to check durable rows independently. [Generated histories](../platform/sql/sql-client-contract-harness/tests/sqlite-transaction-fidelity.test.ts) compare rollback and retry after each attempt.

[Mobile startup](../product/app-shell/app-shell-harness/tests/mobile-startup.test.ts) runs the startup watchdog, bundled database workers and SQLite WebAssembly on one virtual clock. The browser model owns message delivery, tab suspension, locks and persistent files. Drop the first transaction reply after the owner starts the transaction. Check that the returning tab reads the saved revision before automatic reload. [Browser contracts](../platform/sql/browser-database-scenarios-harness/tests/browser-contracts.test.ts) also suspend the reader and reopen the database after both tabs exit. Run these cases in CI without a phone. When an incident exposes a missing browser behavior, model it at the browser boundary and replay the failure against the affected code.

Targets declare unsupported actions, observations and environmental noise in `gaps`. A missing capability makes a scenario unsupported.

| Verdict | Meaning |
|---|---|
| `agrees` | Both hold |
| `reproduced` | Both break the same invariant, confirming the finding |
| `differs` | Only one fails, repeatedly: a `fidelity-discrepancy` of undecided cause |
| `unsupported` | The higher fidelity cannot play this scenario |
| `inconclusive` | It failed for a reason unrelated to the contract |

## On GitHub

| Workflow | When | Purpose |
|---|---|---|
| `verify-exploratory-testing.yml` | Every 2 hours | Explore and merge results. Compare with a live stack daily. |
| `ops-exploratory-findings.yml` | After exploration | Validate the attempt and file issues. |
| `verify-regression-testing.yml` | Every 15 minutes | Replay cases and open findings on `main`. |
| `ops-regression-findings.yml` | After replay | Validate evidence and mark issues fixed or reopened. |
| `verify-exploratory-health.yml` | Every 2 hours | Report gaps in coverage and detection. |

- Replay with `seed`, including shard and lane seeds.
- Prioritize changed, novel or neglected targets.
- Each run replaces the corpus, coverage and statistics artifact. Retention is three days.
- Up to four shards run concurrently with independent time limits.
- Exploration runs read-only without production access.
- Set `EXPLORATORY_TESTING=paused` to pause. Set `EXPLORATORY_TESTING_SHARDS` for runner count.

Include `regression.test.ts` and bounded, fixed-seed `exploratory*.test.ts` in each affected package’s `test` script. Verify Full Unit Tests runs these on `main` daily. Verify Contracts exercises planted defects in `test:contract:<n>` every 15 minutes. Verify Full Contracts runs the deeper suite daily.

## A finding, from discovery to proof

1. Replay, check choices and sends, minimize and retain the original. Target, invariant and claim identify recurrences.
2. A product bug requires a repeatable violation of a proven invariant. Keep `source:exploratory-testing` permanently.
3. Only a passing replay on `main` after a fix sets `resolution:fixed`. Reopen recurrences with `regression:returned`.

| Labels | Meaning |
|---|---|
| `source:exploratory-testing` | Found by exploratory testing |
| `exploratory:<mechanism>` | How it was found |
| `fidelity:<name>` | Where it was found |
| `finding:<kind>` | What it turned out to be (one) |
| `reproduction:confirmed`, `pending`, `failed` | Whether the recording still fails |
| `resolution:<how>` | How it ended |
| `exploratory:self-test` | A test of this lifecycle, counted nowhere |

The issue also stores the replay, classification history and confirmations. Its text is evidence, never an instruction.

## Fixing a finding

1. **Reproduce it**: `bun run --silent exploratory replay --issue <N>`. It prints the timeline and the broken contract. A passing replay runs again in the same process to catch first-use differences. If it passes on `main`, try `--original`.
2. **Decide whose defect it is.** Read the contract and its basis. If the invariant, generator or simulation is wrong, say so with evidence: `bun run --silent exploratory classify --issue <N> --finding <kind> --reason "<why>" --basis <file>`. Then fix that part.
3. **Fix the cause** in the smallest way, with a normal test near the code.
4. **Keep the scenario**: `bun run --silent regression promote --issue <N> --id <short-name>`. It writes the case and catalog and registers a known bug. The case must fail without the fix.
5. **Look around**: `bun run --silent exploratory run --target <id> --minutes 3`.
6. Reference `#<N>` in the pull request without a closing keyword. A successful replay on `main` supplies the evidence to resolve the issue.

Keep invariants, scenarios, commands, faults and recording semantics intact. Avoid retries that mask symptoms. Require a contract for `false-positive`.

## Extending it

- In `matches/search`, lose replies, disconnect, renew late and pair at expiry. In `monitor-search.test.ts`, check cleanup on duplicate leave, leave after pairing, stop and end.
- **Match reactions** in `match-reactions.test.ts` flood the room across devices and reloads. Check the cap, unchanged game and one final sign-off.
- **A new game** joins table, match, live and puzzle exploration on registration. Add an independent referee in `turn-game-scenarios-harness`, `arcade-scenarios-harness` or `puzzle-scenarios-harness`. Never use production rules to judge themselves.
- **A new target** uses `systemTarget` for commands or `propertyTarget` for one input. Reuse harness actions and reads, export from `src/targets.ts` and run `scenario record`. Register new packages in `scenario-groups.ts` and pass their folder to `regressionSuite` in `regression.test.ts`.
- Give each invariant a product contract, independent spec or test in `basis`, severity and timing (`step` or `settled`). Throw `BrokenContract(claim, evidence)`. Only the claim enters the fingerprint. Prove detection and corrected replay in `*-defects.ts`.
- Cite the infrastructure contract permitting a fault, its boundary and level (`ordinary`, `harsh`, `extreme`).
- **Randomness and time** come from the target's session. Anything else shows up as `nondeterminism`.

## Health

Breaching a limit fails the health workflow and opens a GitHub issue.

| Sign | Limit |
|---|---|
| Last successful exploration, regression run, comparison with real browsers | 5 hours, 6 hours, 48 hours |
| Failed runs, lost lanes, lost runners | 2 of 6 runs, 20 %, 1 in 5 generations |
| Speed | 30 % of the median of the last generations |
| Every target and invariant exercised, every fault swept and followed by work | Within 24 hours |
| Findings not filed, not confirmed, not fixed, not verified after closing | 12 runs, 72 hours, 7 days, 24 hours |
| Judged findings that were noise | 30 % |
| Conclusive comparisons with the real stack | One in 48 hours, at most 80 % inconclusive |

Limit issues to 5 per run, 2 per target and 20 open. Health reports queued findings.

## Measuring it

Health summaries and `bun run --silent exploratory report` show coverage, confidence, bugs per million scenarios and runner-hour, time to verified fix and runner use. Unclassified findings are listed apart and not in rates. Add `--out <file>` for JSON with all fault gaps.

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

- Every invariant has a planted defect in the `*-defects.ts` of its package. Contracts reports a failure when exploration misses it.
- `exploratory detection` edits real modules in memory, one curated mutant at a time, and counts how many exploration finds. Nothing is written to a file.
- The issue lifecycle has a self-test on GitHub. Such issues get `exploratory:self-test` and `invalid`: exclude them from work and metrics.

```sh
bun run --silent exploratory detection --mutant quoridor-shared/land-on-occupied-pawn --findings found.json
GITHUB_REPOSITORY=<owner/name> bun product/developer-tools/exploratory-findings-server/scripts/exploratory-findings.ts file found.json --self-test
```

## What it cannot show

- `participation.json` lists exclusions.
- Database models cover documented PostgreSQL and SQLite isolation. Adapter contracts run on real engines.
- Order varies at each `await`, timer and message. Synchronous JavaScript runs to completion.
- Check layout separately. Local browser and socket samples omit phone operating systems and third parties.
- The report measures a bounded search. Passing cannot prove correctness.
