# Audit progress and continuation ledger

Anchor commit `e83e29f4f097f8adfc2a796757cfeb17adecd615`. Run `bun docs/audits/bdd/verify.ts` from the repository root to recheck the inventory, hashes, joins, local links, assignments, evidence and totals. This is a read-only consistency check. It cannot establish intent or rerun the product. The evidence files use literal tabs, one physical row per item, a header and compact JSON fields. Read them with quote interpretation disabled. Source lines are one-based. Variant keys retain their original IDs. Separate review fields from probe results.

## Work in order

|Stage|Evidence and scope|Status of this check|
|---|---|---|
|Source and method|Read the article including references. [Rubric](rubric.md) fixed before inventory.|PASS|
|Physical scope|Tracked and physical paths agreed. [499 SHA-256 digests](evidence/manifest.sha256) checked against original tree.|PASS|
|Generation|Fresh Git archive, Bun 1.4.3, frozen install with scripts suppressed, repository generation, two-worker ceiling.|PASS|
|Static validation|Initial unprepared/temporary environment lacked prerequisites. After preparation, specification and conformance validation passed. Nine wording warnings retained. Actual ownership command passed against an empty range.|PASS for static validation, UNVERIFIED for ownership history|
|Example discovery|Cucumber tree, expansions, registration, scenario worlds, variants, typed arguments, shard inventory and source joins. A first release registration needed a manifest. Registration succeeded using an inert local endpoint description.|PASS for registration|
|Execution|Whole-owner baseline interrupted during Friends. Recovery used the project's partitioned scripts. See [run segments](evidence/runs.tsv) and [individual expected runs](evidence/variants.tsv).|FAIL|
|Other adapters|18 decisions and six harness objective files, all 160 observed checks. These overlap the fast command and must not be summed with it.|PASS for these executions|
|Mutation and omissions|Re-matched all identified unread argument occurrences. Sent empty observations through all live objective bindings and isolated partial evidence through actual summary logic. Tested one event for every slice target.|FAIL|
|Models|All 47 routes replayed twice using independent algorithms. Both agree on the same 34 unhandled events. No product binding identified.|FAIL|
|Semantics|Trace and callback indexes cover every example. Specific discrepancies have [occurrence records](evidence/feature-findings.tsv). Dynamic and uncorroborated semantics remain open.|FAIL for identified defects, UNVERIFIED elsewhere|
|Process|Local instructions, templates, change controls, merged descriptions and all current-path histories indexed.|UNVERIFIED|
|Reconciliation|[Verifier](verify.ts) checks file and row closure. Detailed totals are in the [summary](summary.md).|PASS for inventory closure|

## Reproduction notes

Use a separate archive of the anchor to avoid altering existing specification inputs or caches. Preserve the workspace's tool versions and resource ceilings. The initial baseline used these commands in the prepared copy. The ownership command requires the actual local Git history.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run generate --concurrency=2 --cache=local:rw
bun product/developer-tools/release-gate-harness/scripts/verify-specs.ts
bun product/developer-tools/release-gate-harness/scripts/verify-conformance.ts
VERIFY_TEST_CONCURRENCY=2 bun product/developer-tools/release-gate-harness/scripts/spec-run.ts --keep-going
```

For interrupted work, look up each missing `path` and `variant` in [variants](evidence/variants.tsv) and its owner and slice in [shards](evidence/shards.tsv). Run the matching package's `test:spec:N` for numbered parts and `test:spec` for unpartitioned owners. The harness uses a one-failure bail within an invocation, so reconcile the expected set again after any failure. Read the fresh `.cache/harness-report/<bucket>/evidence` JSON files, verify the source digest and join on path plus the exact `scenario:<name> [<variant>]` obligation, omitting the bracketed part for unvaried scenarios. Preserve multiple observations. A stale or conflicting observation cannot fill a missing one. The temporary archive and scripts are not required to read the audit.

The [exception list](evidence/exceptions.tsv) maps each failing case to its displayed label and stable variant ID using the registration metadata, then joins the runner's failing step and definition to the original clause. The table also includes separately diagnosed execution omissions. A runner failure is distinct from a BDD violation.

For the supplementary checks use these same boundaries in disposable tooling. No private endpoint, secret or live write is needed to reproduce the controlled failures.

* Read `specPackages`, `sharedSteps`, `externalSteps`, `packageSpecs` and the Cucumber AST. Load each steps index in a separate Bun process with the repository preloads and conditions. Include the product live and release indexes. For every compiled tuple compare `worldLifecycle`, `scenarioVariants` and `matchStep` output with the static source site. Walk TypeScript callback parameters and local and imported identifiers. Re-match the [changed text](evidence/unread-values.tsv) with exactly one changed capture.
* Use the registered DMN and OpenSLO harness bindings with their normal Bun bridges. Compare every generated case, firing rule and applicable layer to the adapter report. For missing evidence substitute a metrics client whose time-series and instant methods both return empty arrays. Keep real indicator definitions, evaluation and bridge policy. Run the two host-limit test fixtures independently. Both passed their own expectations, totaling seven Bun tests.
* Call `evaluateObjective` with one good event at 2026-11-30 23:59 UTC and a fixed end one minute later for each time-sliced contract. For each decision or objective file give `evaluateLines` the fresh source hash and only one successful bound or first-target record. Inspect the corresponding comparison or objective line independently.
* Start each model route at the root. For each event compare active states in XState 5.33.2 with an independent walk up each active leaf's ancestor chain, applying transitions and entering initial children and parallel regions. Record missing edges before checking all required end states. Recheck each citation from its stated line.
* Examine the original [terms](evidence/terms.tsv), [policy entries](evidence/requirements.tsv), [example outcomes](evidence/outcomes.tsv) and [history](evidence/provenance.tsv) alongside the linked examples. The initial evidence search used local history without remote polling. Path history does not follow arbitrary renames.

## Final reconciliation

All expected local entries have been accounted for. The [exceptions](evidence/exceptions.tsv) cover every known instance without a passing result. The [criterion matrix](evidence/assessment.tsv) and [unit ledger](evidence/units.tsv) use the same path and line key. Preserve the original evidence snapshot when resuming review. Recheck the digests and run only the missing or affected host obligations for a follow-up, with separate records for new code or configuration. Keep actual execution, semantic review and stakeholder confirmation as separate decisions.

## Baseline and unresolved evidence

Local fast baseline — **7,000 PASS, 17 FAIL, 6 UNVERIFIED** of 7,023 unique expected feature instances. The first run ended with exit 143. The recovery used individual package partitions and completed all 168 Games partitions. Only digest-matched scenario records count as observations. Repeated runs count once. There were 251 successful runner segments including 15 whole-package runs. A runner segment may also contain decision and objective checks. See [per-run status](evidence/runs.tsv), [all observations](evidence/observations.tsv) and [all variants](evidence/variants.tsv).

During runtime part 0 the local runner started the Pong rematch after three passing Light Cycles examples. It produced no Pong verdict. I terminated that Bun child 456 seconds into the partition, after it had exceeded the configured 240-second test timeout. The wrapper exited 1. The interruption left no recorded assertion result. See `product/journeys/specs/pong-game.feature:9` and `product/app-shell/app-shell-harness/src/pong-journey.ts:48–81` for the separate 90-second virtual rally bound. No root cause for the overrun is established.

The runtime partition was rerun without the already attempted rematch, first with standard bail and then permitting remaining tests to run. The second recovery recorded 10 PASS and one FAIL. Both reproduced the same keyboard failure. Reported failures take precedence over any successful repeat. For subsequent interrupted partitions the temporary supervisor records a stall after more than 330 seconds without a new obligation, allowing an additional 90 seconds beyond the harness timeout. Unfinished instances retain UNVERIFIED status.

The second main process also ended with exit 143 during Games part 0. Its 18 observed runs were preserved and the partition retried. The following run resumed the outstanding partition manifest with a higher per-invocation bail count. Only independently recorded results were credited.

The first Synthetic Population attempt stopped during playing-pong after 340 seconds without an obligation. A recovery reached the finished Pong continuity case and again stalled. A further invocation passed 24 cases with four deferred for isolated execution. All four deferred cases and the rematch were each run with the real entry and one selected example, with a separate 330-second wall limit. Each returned timeout code 124 without a recorded scenario verdict. See `product/journeys/specs/pong-game.feature:9`, `specs/synthetic-population/playing-pong.feature:8,24`, `specs/synthetic-population/synthetic-user-continuity.feature:49` and `specs/synthetic-population/synthetic-users-play-each-other.feature:30`. The virtual rally limit differs from elapsed time on this machine.

Runtime part 11 recorded a host-limit warning for `product/journeys/specs/critical-journeys.feature:16` followed by a Bun pass. The bridge emitted no scenario verdict. The fast evidence stays UNVERIFIED and the misleading test result is X02. The live path was not exercised.


The live host and release selection indexes establish eligibility only. Deployment-specific credentials, actual health results, browser edition coverage, operational windows and independent stakeholder confirmation were not present in this snapshot. Do not treat registration or synthetic negative probes as deployment validation. For remaining semantic judgments use the original requirement, all affected rows and actual observation route, then seek independent discriminating examples. Retain every open item until evidence changes its status.
