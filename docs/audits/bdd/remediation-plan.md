# BDD remediation plan

Proposed work only. No product, specification, automation or CI change was made. The target is a trustworthy answer to each named promise. Preserve the existing examples, negative checks, variants, fixed clocks, replay inputs and operational diagnostics throughout. Follow the [finding IDs and occurrence indexes](findings.md).

## 1. Stop missing evidence from closing a requirement

**First owners** — runner, conformance and observability maintainers with the release owner. Covers X02, D02, Q01, Q02 and Q05.

1. Generate a manifest before execution from parsed sources and declared applicability. Identify the rule, example row, host, variant, observation and version of the requirement. Capture the independent list of required hosts and capabilities. Keep existing digests and scenario failure diagnostics.
2. Record the actual path. A conditional exclusion needs its reason, remaining obligations and capable replacement. Make missing, partial, stale or conflicting evidence visible. A required item without proof blocks the aggregate. A suppressed page may coexist with insufficient evidence.
3. Separate empty populations from failed service observations. Generate expected schedule slots from the agreed cadence and calendar. Compare them with reported runs before percentages. Account for delayed ingestion, multiple points, missing dimensions, timezone and cutoff inclusivity. Agree which missed checks count as failure and which mean insufficient evidence. Neither can produce PASS.
4. Change conformance reduction from testing for any successful evidence to comparing required and observed IDs. Prove each comparison, threshold and required alert independently. Include an expected field list for layers that can observe only an answer.
5. Replay [empty sources](evidence/empty-source.tsv), [one event](evidence/checks.tsv), [partial reports](evidence/evidence-reducer.tsv) and the runner's own host-limit fixtures. Remove every obligation in turn. Test stale hashes, duplicate records, conflicting outcomes, absent variants and empty partitions.

**Exit** — the runner and evidence view agree on completeness. All negative probes fail the affected gate or leave it explicitly UNVERIFIED. Existing complete evidence still succeeds. Shadow the new evaluator alongside the old one to diagnose differences, with no green certification for gaps.

## 2. Make each binding sensitive to the story

**Owners** — harness maintainers and each context's developers and testers. Covers X01, X04–X21 and D01.

* Start with [all 872 argument uses](evidence/unread-values.tsv). For each, choose a literal, check an established identity or use the variable in the operation or comparison. Migrate shared definitions together with all consuming hosts. Require a differing observation or explicit domain refusal for a meaningful alternate. A compile error or a failed setup unrelated to the changed value is insufficient.
* Put identity and data integrity first. Compare exact remaining participants, recipient and mailbox, game and perspective, retained records and access decisions. Maintain independent expected sets sourced from an approved rule. Record which of the 14 [capabilities](evidence/requirements.tsv) require an operation on which boundary. Close the 73 missing comparisons, including the four currently hidden by whole-table agreement.
* Keep configuration and readiness checks as named functional specifications. Add transaction witnesses in controlled environments for opening, joining, shared change delivery, reporting, billing and sign-in. Use test accounts and disposable destinations. Do not send actual external reports, charge users or expose production data. Preserve applicable production-safe checks.
* Test layout stability on a capable host, preserve fast timing and visibility assertions and distinguish successful access from mere visibility. Enumerate supported controls and editions from an independent contract. Include an intentionally unreachable control, delayed shift and wrong destination as negative controls.
* Separate one-second preference persistence from the automatic transition. Reproduce the failing advancement on each affected game. Require two attempts against one completed puzzle and exactly one resulting advance. Retain the offline example, single-request path and all current deadlines.
* Reopen the original attempt from the person's history. Exercise the offered provider, member and sharing actions, including an inert control and a wrong destination. Check connection advice against a contradictory message. Observe the whole opening interval for transient loading and movement.
* Distinguish wrong rejection reasons, stale but correctly categorized messages, drafts that exist but cannot be changed, new attempts that cannot start while old ones remain and an incomplete export containing valid keys. Keep negative privacy and previous-edition checks in the same migration.

**Exit** — every changed callback has an observation-level counterexample, each original obligation has a successor and there are no unexplained changes in the case by variant matrix. Compare release and health bindings separately from local execution.

## 3. Give each example an independent purpose

**Owners** — product owner, technical owner of each lower-level contract and an independent test perspective. Covers B01–B05, U01–U04, X03, X08, X13 and Q04.

* Resolve the questions below in examples before implementing changes. Use one accepted case, one discriminating counterexample and further combinations where the rule warrants them. Apply this technique where the rule calls for a distinction.
* Under [B01 and B02](evidence/feature-findings.tsv), replace operational restatements and test fixture labels with named starting facts, events and observable results. Keep reusable mechanics behind the driver. Publish a compact shared initial catalog for the ten persisted-write cases. Preserve both sides of all five write positions.
* Reconcile join versus disconnected reopening and reconnecting. Keep stopped links and both timing orders. Add each discriminating time case in B05 for sign-in, account matching, export, subscriptions, offline grace, provider availability, debug history and round transitions and separate stated provenance from product rationale. Require stakeholder confirmation before assigning a new business reason.
* Keep release configuration checks. Additionally model two competing checks, a continuing release and failed preparation with controlled barriers, observable state and isolated workflow execution. Ensure failure to notify and failure to open can fail separately.
* Reconcile half credit with the direction of a rating change at equal difficulty and at both limits. Preserve the rating comparisons, add exact final values at each fixed point and check for completed attempts. Track the keyboard, Pong and game execution discrepancies separately from changes to the specifications.
* Apply the [vocabulary](vocabulary.md), generate a navigable context map and restore valid citations. Link duplicates across contexts where the same intent is reused. Preserve differing drivers, perspectives, ordering and boundaries. Keep actual accessibility interactions in the visible behavior.

**Exit** — a reader can predict the outcomes for the recorded discriminating inputs and explain the affected person's benefit, or the caller's contract, without opening implementation files. Updated wording and the same revision's adapters execute together.

## 4. Connect models, simulations and generated tests

**Owners** — model and simulation maintainers with domain representatives. Covers M01–M03, Q03, D01, D02 and the advanced testing review.

1. Resolve the 96 bad chart references and missing route citation. Assign owners to assumed states. Explicitly distinguish examples under discussion from agreed requirements. Keep all routes and their stated intermediate results.
2. Replay each event with applicability and expected intermediate effects. Repair the four invalid routes and verify all affected parallel regions. Run the same stream against a product driver with an independent observer. Retain every prior terminal assertion. A rejected action needs an explicit expected refusal. Minimize failing paths while retaining the seed and original path.
3. Publish a map from every decision rule to concrete accepted, refused, numeric boundary and layer-specific cases. Preserve generated combinations, model transitions and global invariants. A minimized example should be readable without editing the generator. Do not assert that integer neighbors cover a continuous domain.
4. Keep seeded timing probes, virtual-time sessions and deterministic fault injection. Identify sample population, units, seed, workload, observation boundaries and count in every report. For each rolling objective establish the actual operational source or approve a narrower simulated contract while retaining the wider promise as open until resolved.
5. Expose checkpoint violations with the rule, actor, triggering action, before/after observations and replay data. Distinguish “never across the checked interval” from “absent at the final read”. Check that the monitor was armed and saw an opportunity to fail.

**Exit** — invalid steps cannot disappear, observers disagree on deliberately faulty transitions, generated runs are reproducible and simulated evidence cannot be confused with measured populations.

## 5. Preserve the process and control regressions

**Owners** — product, engineering, testing and CI maintainers. Start these habits with the first repair.

* Add example discovery to internal change guidance, agent instructions and the authorized change template. Capture beneficiary or caller, value or contract, an unresolved question, the discriminating example, expected result, participant perspectives and a dated decision. Keep a compact link to the source. Any meeting or document format can capture the decision.
* Suggested agent instruction — “Describe the requested effect and show a concrete example before editing behavior. Mark unconfirmed assumptions. Ask the decision owner about conflicting outcomes. Have a separate test perspective produce a plausible failing alternative. Preserve the requirement while repairing implementation, report what actually ran and keep unproven claims open.”
* Store the approved example and a failure against the old behavior where feasible. During regressions distinguish intentionally changed policy from a broken implementation. Do not let the same generated artifact define the subject, expected result and its approval.
* Implement the [enforcement plan](enforcement.md). Publish the same indexed requirements, examples and results as living documentation. Make release gaps visible by owner, source and missing observation. Reconcile the complete [inventory](inventory.md) after migration, including support files, model routes and all host selections.
* Measure before and after with identical seeds, worker ceilings, cold and warm cache conditions and shard membership. Track total work, slowest shard, tail time, peak memory, timeouts, repeatability and case counts. Cache parsed contracts and compile indexes once, use bounded concurrency and multiplex existing traces. Run cheap discovery on changes, broader comparisons on affected dependencies and complete release verification before certification. Preserve existing runtime budgets. Investigate any regression before replacing the old path.

**Exit** — reproducible before/after evidence and an explicit old-to-new map for every obligation. No retired check without its retained requirement and replacement witness. No improvement inferred by removing difficult tests, skipping hosts, loosening thresholds or averaging unresolved cases.

## Product decisions that remain open

|Decision owner|Question to settle with an example|
|---|---|
|Operations|Which records, stores, start or completion times, waits, retry outcomes and reporting schedules establish each operational promise?|
|Games and observability|What population does each four-week promise describe, and how are frame durations rounded?|
|Identity and billing|Which identity method is offered on each host, how is exact expiry measured, and what safe witness demonstrates payment mode and success?|
|Access owners|Which capabilities are genuinely local, and what independently shows enforcement for each other capability?|
|Chess and games|Why is Lichess provenance required, and does Companion name the broader character whose chess role is Puzzle Assistant?|
|Model owners|Which assumed states and intended refusals are authoritative, and which routes must be maintained as product journeys?|

These questions do not excuse current mismatches. They prevent a proposed fix from silently redefining the product.
