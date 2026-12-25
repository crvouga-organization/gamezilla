# Behavior-driven development audit

**Overall verdict — FAIL** · `e83e29f4f097f8adfc2a796757cfeb17adecd615`
See the [remediation ledger](REPAIRS.md) for subsequent changes, focused reruns and outstanding evidence.


A green run can certify absent evidence. With every live metrics source empty, the real reporting bridge recorded **79 of 81 objectives as passing**. Bun passed the Google sign-in journey after a host limitation skipped its outcome. Changing 872 parameter values in readable examples still selected code that discarded those values. These findings alone prevent certification. The audit establishes defects in the evidence, without claiming each corresponding product behavior is broken.

[Rubric](rubric.md) · [Inventory](inventory.md) · [Findings and corrections](findings.md) · [Vocabulary](vocabulary.md) · [Remediation](remediation-plan.md) · [Enforcement](enforcement.md) · [Ledger](LEDGER.md)

## Scope and verdicts

**499 files discovered, 499 structurally reviewed and indexed, zero omitted.** 469 files contain specification units and 30 support them. 221 files have identified defects and 278 remain UNVERIFIED. Every unit and example has a classification. Complete semantic verification, full runtime coverage and shared agreement remain UNVERIFIED. No inference of compliance from a clean parse, passing run or missing process record.

|Unit counted once|Total|PASS|FAIL|UNVERIFIED|
|---|---:|---:|---:|---:|
|Features|421|0|179|242|
|Decisions|18|0|5|13|
|Named quality objectives|91|0|81|10|
|Product state machine|1|0|1|0|
|Model journeys|47|0|47|0|
|**Specifications**|**578**|**0**|**313**|**265**|

The repository's 467 spec files count each objective file once and exclude the two model documents. This audit counts independently named SLOs and model routes while retaining the chart itself. The [unit ledger](evidence/units.tsv) gives the exact denominator. The [criterion matrix](evidence/assessment.tsv) lists evidence scope, verdicts and shared reporting risks for each specification. By classification, 363 stories include 150 FAIL and 213 UNVERIFIED, 214 lower-level contracts include 162 FAIL and 52 UNVERIFIED, and one non-BDD feature is FAIL. Supporting infrastructure receives its own assessment.

**2,979 scenario declarations** include 122 outlines. After expanding rows and removing duplicate host references, **3,230 examples** have 0 PASS, 657 FAIL and 2,573 UNVERIFIED. All 14,401 clause occurrences resolved against 4,107 used step sites. There were no observed undefined, multiply matched, pending or unused registered definitions in the constructed registries. Implementation fidelity requires separate evidence.

## Violations

Each root cause counts once. The [826 feature finding rows](evidence/feature-findings.tsv) index overlapping effects. Separate decision, quality, model and support indexes retain all locations. Q03 is a population question. Process gaps and candidate wording matches are also excluded from confirmed violation counts.

|Category|IDs|Critical|High|Medium|Low|Total|
|---|---|---:|---:|---:|---:|---:|
|Execution and assertions|X01–X21|0|16|5|0|21|
|Decision and comparison coverage|D01–D02|0|2|0|0|2|
|Quality and evidence|Q01, Q02, Q04, Q05|1|2|1|0|4|
|Models and traceability|M01–M03|0|2|1|0|3|
|BRIEF, narrative and examples|B01–B05|0|0|5|0|5|
|Shared vocabulary and references|U01–U04|0|0|3|1|4|
|**Confirmed**||**1**|**22**|**15**|**1**|**39**|

The five BRIEF dimensions overlap. Among expanded examples, the [case index](evidence/scenarios.tsv) records 4 with a business language finding, 75 with a real data finding, 79 with an intention finding, 39 with an essential detail finding and 3 with a focus finding. Other dimensions remain UNVERIFIED wherever evidence is insufficient. These counts describe affected examples, separate from the 39 root causes.

## What the baseline demonstrates

[Exceptions and unobserved later clauses](evidence/exceptions.tsv) · [All expected fast executions](evidence/variants.tsv) · [Every observation](evidence/observations.tsv)

* Repository specification and conformance checks passed with nine wording warnings. The ownership check passed over an empty comparison. Static assignment was exact across 429 fast paths and 1,294 slices.
* Local fast baseline — **7,000 PASS, 17 FAIL, 6 UNVERIFIED** of 7,023 unique expected feature instances. The first run ended with exit 143. The recovery used individual package partitions and completed all 168 Games partitions. Only digest-matched scenario records count as observations. Repeated runs count once.
* Across 3,230 source examples, local execution produced 3,176 PASS, 5 FAIL and 49 UNVERIFIED. Of the 49, 43 were registered only for synthetic runs. The other six comprise the host-limited Google handoff and five Pong cases.
* The keyboard return from Settings failed twice at `product/app-shell/specs/accessibility.feature:57`. The simulated keyboard never reached Back, leaving return to Spaces and focus restoration unobserved. Five Pong instances exceeded independent 330-second limits. Six games missed the resignation cue and six missed the return to friend setup. Three games passed the saved delay check but failed to advance automatically. A Chess puzzle rating read 1530 when the example required less than 1500. These are execution findings. The BDD verdict is independent of whether intended behavior currently works.
* Separate full decision and harness-objective execution passed 160 checks. All 85 decision rules fired. Of 1,187 generated cases, 73 lack server comparison for 14 capabilities. 33 of those are hidden by server agreement elsewhere in their table. An individual conformance line could also pass on registration alone or one objective in a multi-target file.
* Controlled empty-source execution returned 381 passes and two failures over 383 checks. Only the two tab targets correctly rejected absent measurements at the objective boundary. All 20 time-sliced targets accepted one good event over seven days. 18 explicitly restrict missing evidence.
* Independent chart replay found 34 unhandled events across four journeys. Two still reached their required final states. The repository has no identified product execution path for these model routes. 96 chart citations and one route reference are broken.
* Live, production, release and real-device outcomes are UNVERIFIED. Registration, controlled local substitutes and empty-source probes establish no deployment facts.

## Highest-impact action

1. Require complete evidence for every scheduled observation, host, capability, comparison and target. Preserve quiet alerting separately. Make a missing observation unable to certify success.
2. Repair actor, recipient, viewpoint and value handling across all 235 affected callbacks. Keep readiness tests and add the actual transaction, delivered result, data content or explanation where promised.
3. Connect model events to independent product observations and check every transition. Keep deterministic simulations and generated variants with explicit populations and seeds.
4. Resolve the exact cutoffs for sign-in, confirmation, export, billing, debug history and round results, refresh boundary, offline order, complete control and browser coverage, recovery scope and operational tolerances with discriminating examples. Preserve neighboring cases.
5. Record owner intent, a proposed solution and an independent counterexample before behavior changes. Historical owner input exists, but example-first development and independent business, development and testing perspectives for the whole suite are UNVERIFIED.

## Limits of the conclusion

The complete file set was parsed, classified and joined to available execution evidence. Every example was joined to its callbacks and compared with every sibling in its rule. Semantic review examined candidate defects, duplicates, boundaries, helper behavior and cross-source conflicts. It did **not** establish every assertion's semantic correctness through every dynamic helper or independently validate every BRIEF judgment with domain owners. Static searches and modified binding inputs cannot substitute for executing every alternative. The violation count is a demonstrated minimum. The [ledger](LEDGER.md) locates every unresolved item. All remaining uncertainty is visible in the verdicts. No product source, existing specification, test harness or CI file was changed.
