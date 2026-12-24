# Specification and execution inventory

Snapshot `e83e29f4f097f8adfc2a796757cfeb17adecd615`. This page and its linked, tab-separated indexes form one inventory. Physical enumeration and tracked paths agreed. Every one of the 499 files has a [digest](evidence/manifest.sha256), [file classification](evidence/files.tsv) and [path history](evidence/provenance.tsv). No age, complexity, extension, tag or technique exclusions. There are no step source files under the tree. Runner, helper, assertion and driver references outside it are dependency evidence.

**Review status** — all 499 files underwent structural and content analysis. A status of UNVERIFIED is an explicit evidence gap. Reading a row does not mean every human judgment, runtime route or collaboration claim was established. See [limitations](summary.md) and the [continuation ledger](LEDGER.md). PASS in an observation column applies only to that observation.

## Counting without duplication

|Source|Files|Specification units|Constituent inventory|
|---|---:|---:|---|
|Gherkin|421|421|1,176 rules, 226 backgrounds, 2,857 plain scenarios, 122 outlines, 122 examples blocks, 373 data rows|
|DMN|18|18|85 rules, 1,187 generated inputs, 65 comparisons by layer with 3,373 applicable case comparisons|
|OpenSLO|28|91|91 indicators, 91 named objectives and 92 target checks, including two in one Pong objective|
|Product chart|1|1|439 state nodes including root, 1,183 transitions, 3,277 source links|
|Model routes|1|47|571 event applications with expected ending states|
|Vocabularies|29|0|1,389 term entries including imports|
|Conformance manifest|1|0|157 entries and settings, including 72 capabilities|
|Total|499|578|30 support files, 469 files containing specification units|

The [unit index](evidence/units.tsv) records each primary subject once. A feature owns its rules and examples. A decision owns its vectors. Each named SLO has its own indicator, time window and targets. Each route is an independently stated event sequence with expected ending states. The chart declares separate transition behavior. Counts of files, tests, inputs, routes and targets are not interchangeable. The repository's own 467-file conformance universe counts the first three file rows. It omits the two root model files and support.

|Classification of feature|Features|Expanded examples|FAIL examples|UNVERIFIED examples|
|---|---:|---:|---:|---:|
|Story-based behavioral specification|363|2,650|544|2,106|
|Lower-level functional specification|57|573|106|467|
|Non-BDD test|1|7|7|0|
|Total|421|3,230|657|2,573|

There are 2,979 declarations, of which 581 have a recorded violation in at least one expansion and 2,398 remain UNVERIFIED. The reusable Auth capability, Room, Matchmaking, Sync Engine, board and database maintenance contracts specify an observable caller boundary. The deployed sign-in feature is a product story. The seven configuration-projection cases are classified by the subject they actually exercise in X03. DMN, SLO, chart and route units are classified as lower-level contracts, including those missing a product binding. Supporting code and documents are classified separately. No executable item is left unclassified. The classification is independent of compliance.

## Verdicts and observations

The [criterion matrix](evidence/assessment.tsv) applies the [rubric codes](rubric.md) to every specification. Each FAIL points to the relevant [finding](findings.md) and its indexed occurrences. A blank S or L means that form is outside the unit's classification. A criterion without sufficient supporting evidence remains UNVERIFIED, even where individual checks passed. Read the matrix together with the [narratives](evidence/narratives.tsv), [rules](evidence/rules.tsv) and [case-level BRIEF fields](evidence/scenarios.tsv). The one non-BDD feature is assessed against the observable contract it purports to exercise.

Counts in the matrix use the stated observation scope per row. The references are case lines for features, the inclusive generated vector range for decisions and target descriptions for named objectives. For the model, use the [transition](evidence/model-transitions.tsv) and [event](evidence/model-replay.tsv) indexes. Chart-only replay does not establish a product observation. A vector passing against its active layers can still have a missing layer. The reporting defects D02 and Q02 are evaluated on the shared aggregation path. Their exposure is listed separately from a demonstrated violation in a unit or binding. Q03 marks a question over the measured population.

Each local example requires every expected fast variant. At the example level, 3,176 recorded PASS for every fast variant, five have at least one FAIL, six lack a complete result and 43 had no fast host. This gives 49 UNVERIFIED for local execution. For the [runner rows](evidence/runner.tsv), operation is the aggregate result at that particular entry. Of 405 fast feature registrations, 395 recorded PASS, five FAIL and five UNVERIFIED. All 63 registrations on health or release paths remain UNVERIFIED for actual operation.

## Example comparisons

[Rule coverage](evidence/rule-coverage.tsv) gives distinct ordered context, action and outcome counts and source justifications. [Contrasts](evidence/contrasts.tsv) compares every pair within the rule, including inherited facts, ordered clauses and attached tables. For each example the index lists siblings with identical inputs, identical outcomes and changed inputs and outcomes. Its detailed comparison favors a different effect and input together, then the fewest clause edits. Differences retain source lines. The sequence column retains interleaving. Clause edits are insertions, removals or substitutions. Reordering can change the distance without changing the set of sentences. These are review aids. Semantic sufficiency remains a separate judgment.

## Trace from requirement to check

1. [Narratives](evidence/narratives.tsv) give each title and the complete shared narrative, including stakeholder, capability and rationale where supplied. The extracted “so” fragment is a navigation aid only. [Structures](evidence/structures.tsv) gives line, parent, prose, raw row values, source steps and instances for all 5,297 constructs. [Rules](evidence/rules.tsv) connects each criterion to its examples, outcome sites and any stated reason for omitting a counterexample. Of 220 rules with one expanded case, 195 explain the absence of a counterexample. Neither a count nor that explanation verifies adequacy.
2. [Scenarios](evidence/scenarios.tsv) gives every declaration line and expanded row, tags, rule, inherited context, event, results, host set, BRIEF, binding, execution and review status. 3,148 examples have all three roles, 43 have action and outcome, 34 have only outcomes and five have context and outcome. Standing conditions and fresh starts can be implicit. Every compiled case has an outcome. There are 248 regression-tagged and 43 synthetic examples. No pending binding or source skip tag was found. Host selection remains conditional.
3. [Clauses](evidence/clauses.tsv) records source path, example line, ordinal, clause line, role, text, attached table, binding and transformed arguments. There are 5,762 contexts, 3,229 actions and 5,410 outcomes including 95 attached table occurrences across roles. [Outcomes](evidence/outcomes.tsv) puts each promise beside the actual callback. Use ordered clauses for interleaved actions. Whitespace is compacted for display. Original files and the digest manifest are authoritative for exact bytes.
4. [Runner registrations](evidence/runner.tsv), [shards](evidence/shards.tsv) and [partition checks](evidence/partition-validation.tsv) show owner, entry, path, assignments and variant counts. [Conditional host rules](evidence/host-conditions.tsv) cover 47 distinct examples with 50 matching conditions. [Host limitations](evidence/host-limits.tsv) records production throw sites. The [expected fast runs](evidence/variants.tsv), [run segments](evidence/runs.tsv) and [observed results](evidence/observations.tsv) keep static eligibility separate from actual evidence. A second observation never creates a second source scenario.
5. [Steps](evidence/steps.tsv) includes all 4,107 registered definition sites in 343 files, expression, callback, references, signals and use count. 1,267 Given, 922 When, 1,907 Then, 11 generic Step. Every site had a use. All compiled clauses resolved uniquely and had an available world at registration. No cross-entry change of binding was found for a shared example. [Paths](evidence/paths.tsv) identifies a candidate check route, [helpers](evidence/helpers.tsv) the associated declaration ranges, calls and signals. The TypeScript dependency scan indexed 2,226 modules. Direct references are syntactic. The breadth-first signal search stops at depth six. Factories, closures, proxies and dynamic driver calls can escape it. A signal or a blank cell is never a semantic verdict.
6. [Each feature issue](evidence/feature-findings.tsv), [discarded values](evidence/unread-values.tsv), [repeated checks](evidence/repeated-checks.tsv), [duplicate examples](evidence/duplicates.tsv) and [wording warnings](evidence/step-warning.tsv) link to the [finding explanations](findings.md). Join on relative path and case line, then clause line or ordinal, then binding site. No cross-file joining by display name.

## Other executable and supporting material

* [Decision rules](evidence/decision-rules.tsv) → [generated cases](evidence/decision-cases.tsv) → [layers](evidence/decision-layers.tsv). The rule ID maps to its source line and every case to the expected outputs, active layers and registration site. [Supplementary adapter executions](evidence/adapter-checks.tsv) includes individual validity, completeness, consistency, binding, agreement and budget results.
* [Indicators](evidence/measures.tsv) → [objective targets](evidence/objectives.tsv) → [empty-source checks](evidence/empty-source.tsv) and [one-event checks](evidence/checks.tsv). Use the SLO name and target label within path. [Reducer probes](evidence/evidence-reducer.tsv) give each incomplete-input result at line level.
* [Chart states](evidence/model-states.tsv), [transitions](evidence/model-transitions.tsv), [source target checks](evidence/model-links.tsv), [journeys](evidence/model-journeys.tsv) and [event-by-event replay](evidence/model-replay.tsv). Join route line and ordinal to the event sequence and chart edge lines. The independent replays establish chart behavior only.
* [Conformance requirements](evidence/requirements.tsv) and [evidence map](evidence/evidence-map.tsv) cover all contexts, tiers, capability mappings, contracts, flags, environments, readiness requirements, disallowed evidence and release gates. [Terms](evidence/terms.tsv), [shared names](evidence/collisions.tsv), [possible aliases](evidence/wording.tsv) and [guide pointers](evidence/documentation.tsv) support the [vocabulary review](vocabulary.md).

## Execution architecture

`libs/release-gate-harness-ts/scripts/spec-packages.ts` enumerates owners and shared and external steps. `libs/harness-ts/scripts/spec-sources.ts` and `test-spec.ts:291–358` select and generate stubs. `pkgs/gherkin-shared-ts/src/parse.ts` expands Cucumber input. `registry.ts` selects expressions, transforms values and chooses worlds and variants. `pkgs/gherkin-server-ts/src/bun-test.ts:59–78,126–205,231` executes the ordered steps, records failure context and disposes the world. It matches on text. Six context clauses use When handlers, two use Then handlers and three outcomes use Given or When handlers. The shared generic Step handles 103 occurrences. Keyword mismatch alone cannot determine semantic correctness.

The repository's 3,278 package-level scenario references include 48 journey examples twice. Deduplication by path and example line gives 3,230. The fast set has 405 features with 3,187 examples, 18 decisions and six objective files. All 1,294 expected source slices across those 429 paths were assigned once. Expansion gives 7,023 fast feature instances, of which 4,923 belong to the shared Games harness. 16 features with 43 examples are synthetic only. Health registration covers 37 features and 91 examples, release registration covers 26 and 48. These intersect. The live and release counts are registration scope before environment selection. See `apps/product-ts/scripts/health-hosts.ts:24`, `health-scope.ts`, `health-stubs.ts` and `release-selection.ts`. No live endpoint was exercised by the audit.

## All files

The final column links findings through their IDs. “Items” means expanded examples, decision inputs, SLO target checks, transitions, route steps, terms or manifest entries as appropriate. File verdicts aggregate contained issues. Support issues have their own verdicts.

|Path|Role|Units|Items|Verdict|IDs|
|---|---|---:|---:|---|---|
|[specs/auth/at-google-and-apple.feature](../../../specs/auth/at-google-and-apple.feature)|Lower-level functional specification|1|11|UNVERIFIED||
|[specs/auth/matching-accounts.feature](../../../specs/auth/matching-accounts.feature)|Lower-level functional specification|1|8|FAIL|B05|
|[specs/auth/provider-trouble.feature](../../../specs/auth/provider-trouble.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[specs/auth/sign-in-ends.feature](../../../specs/auth/sign-in-ends.feature)|Lower-level functional specification|1|4|UNVERIFIED||
|[specs/auth/sign-in-link.feature](../../../specs/auth/sign-in-link.feature)|Lower-level functional specification|1|10|FAIL|B05 X01|
|[specs/auth/sign-in-methods.feature](../../../specs/auth/sign-in-methods.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[specs/auth/sign-in.feature](../../../specs/auth/sign-in.feature)|Story-based behavioral specification|1|6|FAIL|B01 X12|
|[specs/auth/signing-in.openslo.yaml](../../../specs/auth/signing-in.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[specs/auth/stolen-sign-ins.feature](../../../specs/auth/stolen-sign-ins.feature)|Lower-level functional specification|1|4|UNVERIFIED||
|[specs/auth/ubiquitous-language.yml](../../../specs/auth/ubiquitous-language.yml)|Supporting test infrastructure|0|34|FAIL|U03|
|[specs/battleship/battleship-accessibility.feature](../../../specs/battleship/battleship-accessibility.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[specs/battleship/battleship-bots.feature](../../../specs/battleship/battleship-bots.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/battleship/battleship-fleet-placement.feature](../../../specs/battleship/battleship-fleet-placement.feature)|Story-based behavioral specification|1|18|FAIL|X01|
|[specs/battleship/battleship-health.feature](../../../specs/battleship/battleship-health.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/battleship/battleship-hidden-fleets.feature](../../../specs/battleship/battleship-hidden-fleets.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/battleship/battleship-shots.feature](../../../specs/battleship/battleship-shots.feature)|Story-based behavioral specification|1|12|FAIL|X01 X14|
|[specs/battleship/battleship-sinking.feature](../../../specs/battleship/battleship-sinking.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[specs/battleship/battleship-start.feature](../../../specs/battleship/battleship-start.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/battleship/ubiquitous-language.yml](../../../specs/battleship/ubiquitous-language.yml)|Supporting test infrastructure|0|31|UNVERIFIED||
|[specs/billing/access.dmn](../../../specs/billing/access.dmn)|Lower-level functional specification|1|108|FAIL|D01|
|[specs/billing/billing-access-per-person.feature](../../../specs/billing/billing-access-per-person.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[specs/billing/billing-offline-grace.feature](../../../specs/billing/billing-offline-grace.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/billing/billing-plans-details.feature](../../../specs/billing/billing-plans-details.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/billing/billing-plans.feature](../../../specs/billing/billing-plans.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[specs/billing/billing-portal.feature](../../../specs/billing/billing-portal.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/billing/cancellation-feedback.feature](../../../specs/billing/cancellation-feedback.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[specs/billing/deleted-account-payments.feature](../../../specs/billing/deleted-account-payments.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/billing/expired-card.feature](../../../specs/billing/expired-card.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/billing/free-trial.feature](../../../specs/billing/free-trial.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/billing/grace-ends.feature](../../../specs/billing/grace-ends.feature)|Story-based behavioral specification|1|7|FAIL|B05|
|[specs/billing/membership-cancellation.feature](../../../specs/billing/membership-cancellation.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/billing/membership-interval-switch.feature](../../../specs/billing/membership-interval-switch.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/billing/membership-recovery.openslo.yaml](../../../specs/billing/membership-recovery.openslo.yaml)|Lower-level functional specification|4|4|FAIL|Q01 Q05|
|[specs/billing/membership-renewal.feature](../../../specs/billing/membership-renewal.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/billing/open-provider-pages.feature](../../../specs/billing/open-provider-pages.feature)|Story-based behavioral specification|1|2|FAIL|X18|
|[specs/billing/payment-failures.feature](../../../specs/billing/payment-failures.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/billing/payment-provider-switch.feature](../../../specs/billing/payment-provider-switch.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/billing/payments.feature](../../../specs/billing/payments.feature)|Story-based behavioral specification|1|2|FAIL|B01 X11|
|[specs/billing/payments.openslo.yaml](../../../specs/billing/payments.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01 Q05|
|[specs/billing/plus-credit.feature](../../../specs/billing/plus-credit.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/billing/refunds.feature](../../../specs/billing/refunds.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/billing/subscribe.feature](../../../specs/billing/subscribe.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/billing/ubiquitous-language.yml](../../../specs/billing/ubiquitous-language.yml)|Supporting test infrastructure|0|47|FAIL|U03|
|[specs/billing/unreachable-payment-provider.feature](../../../specs/billing/unreachable-payment-provider.feature)|Story-based behavioral specification|1|4|FAIL|B05|
|[specs/chess-board/board-accessibility.feature](../../../specs/chess-board/board-accessibility.feature)|Lower-level functional specification|1|31|FAIL|X01|
|[specs/chess-board/board-annotations.feature](../../../specs/chess-board/board-annotations.feature)|Lower-level functional specification|1|27|UNVERIFIED||
|[specs/chess-board/board-authority.feature](../../../specs/chess-board/board-authority.feature)|Lower-level functional specification|1|24|FAIL|X01|
|[specs/chess-board/board-black-promotion.feature](../../../specs/chess-board/board-black-promotion.feature)|Lower-level functional specification|1|25|UNVERIFIED||
|[specs/chess-board/board-feedback.feature](../../../specs/chess-board/board-feedback.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[specs/chess-board/board-independence.feature](../../../specs/chess-board/board-independence.feature)|Lower-level functional specification|1|14|UNVERIFIED||
|[specs/chess-board/board-interaction.feature](../../../specs/chess-board/board-interaction.feature)|Lower-level functional specification|1|39|FAIL|X01|
|[specs/chess-board/board-motion.feature](../../../specs/chess-board/board-motion.feature)|Lower-level functional specification|1|17|UNVERIFIED||
|[specs/chess-board/board-opening.feature](../../../specs/chess-board/board-opening.feature)|Lower-level functional specification|1|7|UNVERIFIED||
|[specs/chess-board/board-options.feature](../../../specs/chess-board/board-options.feature)|Lower-level functional specification|1|38|FAIL|X01|
|[specs/chess-board/board-premoves.feature](../../../specs/chess-board/board-premoves.feature)|Lower-level functional specification|1|21|UNVERIFIED||
|[specs/chess-board/board-promotion.feature](../../../specs/chess-board/board-promotion.feature)|Lower-level functional specification|1|6|UNVERIFIED||
|[specs/chess-board/board-sound.feature](../../../specs/chess-board/board-sound.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[specs/chess-board/board-special-moves.feature](../../../specs/chess-board/board-special-moves.feature)|Lower-level functional specification|1|25|FAIL|X01|
|[specs/chess-board/ubiquitous-language.yml](../../../specs/chess-board/ubiquitous-language.yml)|Supporting test infrastructure|0|70|UNVERIFIED||
|[specs/chess/assistant-observation.dmn](../../../specs/chess/assistant-observation.dmn)|Lower-level functional specification|1|96|UNVERIFIED||
|[specs/chess/game-session-board.feature](../../../specs/chess/game-session-board.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/chess/game-session-chess-rules.feature](../../../specs/chess/game-session-chess-rules.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/chess/game-session-material.feature](../../../specs/chess/game-session-material.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/chess/game-session-play.feature](../../../specs/chess/game-session-play.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/chess/game-session-position-draws.feature](../../../specs/chess/game-session-position-draws.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/chess/lichess-file.feature](../../../specs/chess/lichess-file.feature)|Story-based behavioral specification|1|2|FAIL|B04|
|[specs/chess/multiplayer-accessibility.feature](../../../specs/chess/multiplayer-accessibility.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/chess/multiplayer-clock.feature](../../../specs/chess/multiplayer-clock.feature)|Story-based behavioral specification|1|1|FAIL|U02|
|[specs/chess/multiplayer-flip-board.feature](../../../specs/chess/multiplayer-flip-board.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[specs/chess/multiplayer-game-record.feature](../../../specs/chess/multiplayer-game-record.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/chess/play-multiplayer-chess.feature](../../../specs/chess/play-multiplayer-chess.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/chess/puzzle-accessibility.feature](../../../specs/chess/puzzle-accessibility.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/chess/puzzle-assistant-accessibility.feature](../../../specs/chess/puzzle-assistant-accessibility.feature)|Story-based behavioral specification|1|5|FAIL|U01|
|[specs/chess/puzzle-assistant-context.feature](../../../specs/chess/puzzle-assistant-context.feature)|Story-based behavioral specification|1|11|FAIL|X16|
|[specs/chess/puzzle-assistant.feature](../../../specs/chess/puzzle-assistant.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/chess/puzzle-controls.feature](../../../specs/chess/puzzle-controls.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/chess/puzzle-feed.feature](../../../specs/chess/puzzle-feed.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/chess/puzzle-objective.feature](../../../specs/chess/puzzle-objective.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/chess/puzzle-refusals.feature](../../../specs/chess/puzzle-refusals.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/chess/puzzle-review.feature](../../../specs/chess/puzzle-review.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/chess/puzzle-sound.feature](../../../specs/chess/puzzle-sound.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/chess/solve-chess-rules.feature](../../../specs/chess/solve-chess-rules.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[specs/chess/solve-flow.feature](../../../specs/chess/solve-flow.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/chess/solve-move-rules.feature](../../../specs/chess/solve-move-rules.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/chess/solve-show-solution.feature](../../../specs/chess/solve-show-solution.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/chess/ubiquitous-language.yml](../../../specs/chess/ubiquitous-language.yml)|Supporting test infrastructure|0|159|FAIL|U03 U04|
|[specs/conformance.yaml](../../../specs/conformance.yaml)|Supporting test infrastructure|0|157|FAIL|D01 D02 Q01 Q02 U03 X02 X05|
|[specs/connect-four/connect-four-accessibility.feature](../../../specs/connect-four/connect-four-accessibility.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[specs/connect-four/connect-four-bots.feature](../../../specs/connect-four/connect-four-bots.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/connect-four/connect-four-health.feature](../../../specs/connect-four/connect-four-health.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/connect-four/play-connect-four.feature](../../../specs/connect-four/play-connect-four.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/connect-four/ubiquitous-language.yml](../../../specs/connect-four/ubiquitous-language.yml)|Supporting test infrastructure|0|18|UNVERIFIED||
|[specs/db-indexes/budgets.feature](../../../specs/db-indexes/budgets.feature)|Lower-level functional specification|1|4|FAIL|B02|
|[specs/db-indexes/execution.feature](../../../specs/db-indexes/execution.feature)|Lower-level functional specification|1|10|FAIL|B02|
|[specs/db-indexes/ownership.feature](../../../specs/db-indexes/ownership.feature)|Lower-level functional specification|1|7|FAIL|B02|
|[specs/db-indexes/persisted-interruption.feature](../../../specs/db-indexes/persisted-interruption.feature)|Lower-level functional specification|1|10|FAIL|B02|
|[specs/db-indexes/planning.feature](../../../specs/db-indexes/planning.feature)|Lower-level functional specification|1|16|FAIL|B02|
|[specs/db-indexes/retirement.feature](../../../specs/db-indexes/retirement.feature)|Lower-level functional specification|1|10|FAIL|B02|
|[specs/db-indexes/ubiquitous-language.yml](../../../specs/db-indexes/ubiquitous-language.yml)|Supporting test infrastructure|0|21|UNVERIFIED||
|[specs/developer-tools/checkpoints.feature](../../../specs/developer-tools/checkpoints.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[specs/developer-tools/data-notebook.feature](../../../specs/developer-tools/data-notebook.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[specs/developer-tools/release-check.feature](../../../specs/developer-tools/release-check.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/developer-tools/test-world-views.feature](../../../specs/developer-tools/test-world-views.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/developer-tools/ubiquitous-language.yml](../../../specs/developer-tools/ubiquitous-language.yml)|Supporting test infrastructure|0|22|UNVERIFIED||
|[specs/feedback/attachments.feature](../../../specs/feedback/attachments.feature)|Story-based behavioral specification|1|17|UNVERIFIED||
|[specs/feedback/bug-report-accessibility.feature](../../../specs/feedback/bug-report-accessibility.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/feedback/debug-info.feature](../../../specs/feedback/debug-info.feature)|Story-based behavioral specification|1|11|FAIL|B05|
|[specs/feedback/delivery.feature](../../../specs/feedback/delivery.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[specs/feedback/opening-a-bug-report.feature](../../../specs/feedback/opening-a-bug-report.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/feedback/receiving-bug-reports.feature](../../../specs/feedback/receiving-bug-reports.feature)|Story-based behavioral specification|1|1|FAIL|X11|
|[specs/feedback/receiving-bug-reports.openslo.yaml](../../../specs/feedback/receiving-bug-reports.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[specs/feedback/reporting-a-bug-about-one-thing.feature](../../../specs/feedback/reporting-a-bug-about-one-thing.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/feedback/reporting-a-bug.feature](../../../specs/feedback/reporting-a-bug.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[specs/feedback/screenshots.feature](../../../specs/feedback/screenshots.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/feedback/sending-bug-reports.openslo.yaml](../../../specs/feedback/sending-bug-reports.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01|
|[specs/feedback/ubiquitous-language.yml](../../../specs/feedback/ubiquitous-language.yml)|Supporting test infrastructure|0|29|UNVERIFIED||
|[specs/friends/deleted-account-friendships.feature](../../../specs/friends/deleted-account-friendships.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/friends/friend-block.feature](../../../specs/friends/friend-block.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/friends/friend-live-sounds.feature](../../../specs/friends/friend-live-sounds.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/friends/friend-profile.feature](../../../specs/friends/friend-profile.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/friends/friend-remove.feature](../../../specs/friends/friend-remove.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/friends/friend-request-accept.feature](../../../specs/friends/friend-request-accept.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/friends/friend-request-decline-cancel.feature](../../../specs/friends/friend-request-decline-cancel.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/friends/friend-request-inbox.feature](../../../specs/friends/friend-request-inbox.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/friends/friend-request-reach.dmn](../../../specs/friends/friend-request-reach.dmn)|Lower-level functional specification|1|72|UNVERIFIED||
|[specs/friends/friend-request-roles.dmn](../../../specs/friends/friend-request-roles.dmn)|Lower-level functional specification|1|18|UNVERIFIED||
|[specs/friends/friends-gates.feature](../../../specs/friends/friends-gates.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/friends/friends-live-space.feature](../../../specs/friends/friends-live-space.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/friends/friends-profile-changes.feature](../../../specs/friends/friends-profile-changes.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/friends/inbox-items.feature](../../../specs/friends/inbox-items.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/friends/offline-friend-request.feature](../../../specs/friends/offline-friend-request.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/friends/people-search.feature](../../../specs/friends/people-search.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/friends/relationships-after-time-away.feature](../../../specs/friends/relationships-after-time-away.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/friends/social-needs-connection.feature](../../../specs/friends/social-needs-connection.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/friends/ubiquitous-language.yml](../../../specs/friends/ubiquitous-language.yml)|Supporting test infrastructure|0|45|FAIL|U03|
|[specs/games/daily-matched-game-limit.dmn](../../../specs/games/daily-matched-game-limit.dmn)|Lower-level functional specification|1|54|UNVERIFIED||
|[specs/games/daily-matched-game-limit.feature](../../../specs/games/daily-matched-game-limit.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/games/daily-puzzle-limit.dmn](../../../specs/games/daily-puzzle-limit.dmn)|Lower-level functional specification|1|54|UNVERIFIED||
|[specs/games/deleted-account-progress.feature](../../../specs/games/deleted-account-progress.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/games/finding-an-opponent-after-a-game-session.feature](../../../specs/games/finding-an-opponent-after-a-game-session.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[specs/games/finding-an-opponent-clock-choices.feature](../../../specs/games/finding-an-opponent-clock-choices.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[specs/games/finding-an-opponent-devices.feature](../../../specs/games/finding-an-opponent-devices.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/games/finding-an-opponent-without-a-clock.feature](../../../specs/games/finding-an-opponent-without-a-clock.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/games/finding-an-opponent.feature](../../../specs/games/finding-an-opponent.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[specs/games/four-seat-matchmaking.feature](../../../specs/games/four-seat-matchmaking.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/games/game-choices.feature](../../../specs/games/game-choices.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/games/game-history.feature](../../../specs/games/game-history.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/games/game-session-access.dmn](../../../specs/games/game-session-access.dmn)|Lower-level functional specification|1|90|UNVERIFIED||
|[specs/games/game-session-access.feature](../../../specs/games/game-session-access.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/games/game-session-accessibility.feature](../../../specs/games/game-session-accessibility.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/games/game-session-away.feature](../../../specs/games/game-session-away.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/games/game-session-blocking.feature](../../../specs/games/game-session-blocking.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/games/game-session-cannot-win.feature](../../../specs/games/game-session-cannot-win.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/games/game-session-clock.feature](../../../specs/games/game-session-clock.feature)|Story-based behavioral specification|1|11|FAIL|X01|
|[specs/games/game-session-completion.feature](../../../specs/games/game-session-completion.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[specs/games/game-session-connection.feature](../../../specs/games/game-session-connection.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/games/game-session-creation.feature](../../../specs/games/game-session-creation.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/games/game-session-delivery.openslo.yaml](../../../specs/games/game-session-delivery.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[specs/games/game-session-devices.feature](../../../specs/games/game-session-devices.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/games/game-session-draw-offers.feature](../../../specs/games/game-session-draw-offers.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[specs/games/game-session-identity.feature](../../../specs/games/game-session-identity.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[specs/games/game-session-interruption.feature](../../../specs/games/game-session-interruption.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[specs/games/game-session-invitations.feature](../../../specs/games/game-session-invitations.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[specs/games/game-session-offline.feature](../../../specs/games/game-session-offline.feature)|Story-based behavioral specification|1|13|FAIL|U01|
|[specs/games/game-session-open-places.feature](../../../specs/games/game-session-open-places.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[specs/games/game-session-privacy.feature](../../../specs/games/game-session-privacy.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/games/game-session-private-setup.feature](../../../specs/games/game-session-private-setup.feature)|Story-based behavioral specification|1|18|FAIL|X01|
|[specs/games/game-session-readiness.feature](../../../specs/games/game-session-readiness.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[specs/games/game-session-rematch.feature](../../../specs/games/game-session-rematch.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/games/game-session-sides.feature](../../../specs/games/game-session-sides.feature)|Story-based behavioral specification|1|15|FAIL|X01|
|[specs/games/game-sessions.feature](../../../specs/games/game-sessions.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[specs/games/game-sound.feature](../../../specs/games/game-sound.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[specs/games/game-turns.feature](../../../specs/games/game-turns.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[specs/games/live-play.openslo.yaml](../../../specs/games/live-play.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01|
|[specs/games/matched-game-abort.feature](../../../specs/games/matched-game-abort.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[specs/games/matched-game-accessibility.feature](../../../specs/games/matched-game-accessibility.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[specs/games/matched-game-blocking.feature](../../../specs/games/matched-game-blocking.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/matched-game-cannot-win.feature](../../../specs/games/matched-game-cannot-win.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/matched-game-clock.feature](../../../specs/games/matched-game-clock.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/games/matched-game-daily-clock.feature](../../../specs/games/matched-game-daily-clock.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/games/matched-game-daily.feature](../../../specs/games/matched-game-daily.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[specs/games/matched-game-draw-offers.feature](../../../specs/games/matched-game-draw-offers.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[specs/games/matched-game-interruption.feature](../../../specs/games/matched-game-interruption.feature)|Story-based behavioral specification|1|16|UNVERIFIED||
|[specs/games/matched-game-low-on-time.feature](../../../specs/games/matched-game-low-on-time.feature)|Story-based behavioral specification|1|24|UNVERIFIED||
|[specs/games/matched-game-offline.feature](../../../specs/games/matched-game-offline.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[specs/games/matched-game-over.feature](../../../specs/games/matched-game-over.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/games/matched-game-ownership.feature](../../../specs/games/matched-game-ownership.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/games/matched-game-private-setup.feature](../../../specs/games/matched-game-private-setup.feature)|Story-based behavioral specification|1|21|FAIL|X01|
|[specs/games/matched-game-profile.feature](../../../specs/games/matched-game-profile.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/games/matched-game-ratings.feature](../../../specs/games/matched-game-ratings.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[specs/games/matched-game-ready.openslo.yaml](../../../specs/games/matched-game-ready.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[specs/games/matched-game-record.feature](../../../specs/games/matched-game-record.feature)|Story-based behavioral specification|1|17|FAIL|X01|
|[specs/games/matched-game-recovery.feature](../../../specs/games/matched-game-recovery.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/games/matched-game-rematch.feature](../../../specs/games/matched-game-rematch.feature)|Story-based behavioral specification|1|16|FAIL|X01|
|[specs/games/matched-game-result-notices.feature](../../../specs/games/matched-game-result-notices.feature)|Story-based behavioral specification|1|22|FAIL|X01|
|[specs/games/matched-game-results.feature](../../../specs/games/matched-game-results.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/games/matched-game-review.feature](../../../specs/games/matched-game-review.feature)|Story-based behavioral specification|1|11|FAIL|X01|
|[specs/games/matched-game-rules-draw.feature](../../../specs/games/matched-game-rules-draw.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/games/matched-game-sides.feature](../../../specs/games/matched-game-sides.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/matched-game-turn-notices.feature](../../../specs/games/matched-game-turn-notices.feature)|Story-based behavioral specification|1|18|FAIL|X01|
|[specs/games/matched-game-turn-reminders.feature](../../../specs/games/matched-game-turn-reminders.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[specs/games/matched-game-turns.feature](../../../specs/games/matched-game-turns.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[specs/games/matched-game-watch-access.dmn](../../../specs/games/matched-game-watch-access.dmn)|Lower-level functional specification|1|9|UNVERIFIED||
|[specs/games/matched-game-watchers.feature](../../../specs/games/matched-game-watchers.feature)|Story-based behavioral specification|1|21|FAIL|X01|
|[specs/games/matched-game-without-turns.feature](../../../specs/games/matched-game-without-turns.feature)|Story-based behavioral specification|1|36|FAIL|X01|
|[specs/games/multi-seat-games.feature](../../../specs/games/multi-seat-games.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/games/multi-seat-recovery.feature](../../../specs/games/multi-seat-recovery.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/multi-seat-stand-ins.feature](../../../specs/games/multi-seat-stand-ins.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[specs/games/puzzle-accessibility.feature](../../../specs/games/puzzle-accessibility.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/games/puzzle-adding-game-choice.feature](../../../specs/games/puzzle-adding-game-choice.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/games/puzzle-adding.feature](../../../specs/games/puzzle-adding.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/games/puzzle-attempt-resume.feature](../../../specs/games/puzzle-attempt-resume.feature)|Story-based behavioral specification|1|13|FAIL|X20 X21|
|[specs/games/puzzle-controls.feature](../../../specs/games/puzzle-controls.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[specs/games/puzzle-custom-play.feature](../../../specs/games/puzzle-custom-play.feature)|Story-based behavioral specification|1|1|FAIL|X01|
|[specs/games/puzzle-exhaust.feature](../../../specs/games/puzzle-exhaust.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/games/puzzle-feed-gates.feature](../../../specs/games/puzzle-feed-gates.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/games/puzzle-feed-sticks.feature](../../../specs/games/puzzle-feed-sticks.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/games/puzzle-feed.feature](../../../specs/games/puzzle-feed.feature)|Story-based behavioral specification|1|22|FAIL|X21|
|[specs/games/puzzle-file-checking.feature](../../../specs/games/puzzle-file-checking.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[specs/games/puzzle-file-leaving.feature](../../../specs/games/puzzle-file-leaving.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/games/puzzle-file-reuse.feature](../../../specs/games/puzzle-file-reuse.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/games/puzzle-file-saving.feature](../../../specs/games/puzzle-file-saving.feature)|Story-based behavioral specification|1|17|UNVERIFIED||
|[specs/games/puzzle-guest-carryover.feature](../../../specs/games/puzzle-guest-carryover.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/puzzle-guest-play.feature](../../../specs/games/puzzle-guest-play.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/games/puzzle-interruption-recovery.feature](../../../specs/games/puzzle-interruption-recovery.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/games/puzzle-late-watcher.feature](../../../specs/games/puzzle-late-watcher.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/puzzle-limit-upgrade.feature](../../../specs/games/puzzle-limit-upgrade.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/games/puzzle-limits-by-kind.feature](../../../specs/games/puzzle-limits-by-kind.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/games/puzzle-link.feature](../../../specs/games/puzzle-link.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/games/puzzle-load-controls.feature](../../../specs/games/puzzle-load-controls.feature)|Story-based behavioral specification|1|24|FAIL|X01|
|[specs/games/puzzle-load-progress.feature](../../../specs/games/puzzle-load-progress.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/games/puzzle-load-updates.feature](../../../specs/games/puzzle-load-updates.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/games/puzzle-loading-return.feature](../../../specs/games/puzzle-loading-return.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/games/puzzle-management-access.dmn](../../../specs/games/puzzle-management-access.dmn)|Lower-level functional specification|1|4|UNVERIFIED||
|[specs/games/puzzle-matched-play.feature](../../../specs/games/puzzle-matched-play.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/games/puzzle-objective.feature](../../../specs/games/puzzle-objective.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/games/puzzle-offline-days.feature](../../../specs/games/puzzle-offline-days.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/puzzle-offline.feature](../../../specs/games/puzzle-offline.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/games/puzzle-opponent.feature](../../../specs/games/puzzle-opponent.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/puzzle-outcome-sync.feature](../../../specs/games/puzzle-outcome-sync.feature)|Story-based behavioral specification|1|16|UNVERIFIED||
|[specs/games/puzzle-play.feature](../../../specs/games/puzzle-play.feature)|Story-based behavioral specification|1|14|UNVERIFIED||
|[specs/games/puzzle-quota.feature](../../../specs/games/puzzle-quota.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/games/puzzle-rating.feature](../../../specs/games/puzzle-rating.feature)|Story-based behavioral specification|1|14|FAIL|U04 X17|
|[specs/games/puzzle-ready.openslo.yaml](../../../specs/games/puzzle-ready.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[specs/games/puzzle-refusals.feature](../../../specs/games/puzzle-refusals.feature)|Story-based behavioral specification|1|27|FAIL|X01|
|[specs/games/puzzle-review.feature](../../../specs/games/puzzle-review.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[specs/games/puzzle-selection.feature](../../../specs/games/puzzle-selection.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[specs/games/puzzle-skip-clock.feature](../../../specs/games/puzzle-skip-clock.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/games/puzzle-sound.feature](../../../specs/games/puzzle-sound.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/games/puzzle-spectator.feature](../../../specs/games/puzzle-spectator.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[specs/games/puzzle-stats-summary.feature](../../../specs/games/puzzle-stats-summary.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/games/puzzle-stats.feature](../../../specs/games/puzzle-stats.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/secret-choices.feature](../../../specs/games/secret-choices.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[specs/games/shared-victories.feature](../../../specs/games/shared-victories.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/games/solve-flow.feature](../../../specs/games/solve-flow.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/games/solve-move-rules.feature](../../../specs/games/solve-move-rules.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/games/solve-show-solution.feature](../../../specs/games/solve-show-solution.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/games/space-follows-the-host.feature](../../../specs/games/space-follows-the-host.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[specs/games/ubiquitous-language.yml](../../../specs/games/ubiquitous-language.yml)|Supporting test infrastructure|0|198|FAIL|U04|
|[specs/games/unfinished-game-limit.dmn](../../../specs/games/unfinished-game-limit.dmn)|Lower-level functional specification|1|18|UNVERIFIED||
|[specs/games/unfinished-game-return.feature](../../../specs/games/unfinished-game-return.feature)|Story-based behavioral specification|1|24|FAIL|X01|
|[specs/hearts/hearts-accessibility.feature](../../../specs/hearts/hearts-accessibility.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/hearts/hearts-away.feature](../../../specs/hearts/hearts-away.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/hearts/hearts-breaking.feature](../../../specs/hearts/hearts-breaking.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/hearts/hearts-game-sessions.feature](../../../specs/hearts/hearts-game-sessions.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/hearts/hearts-hands.feature](../../../specs/hearts/hearts-hands.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/hearts/hearts-passing.feature](../../../specs/hearts/hearts-passing.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[specs/hearts/hearts-scoring.feature](../../../specs/hearts/hearts-scoring.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/hearts/hearts-tricks.feature](../../../specs/hearts/hearts-tricks.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[specs/hearts/ubiquitous-language.yml](../../../specs/hearts/ubiquitous-language.yml)|Supporting test infrastructure|0|41|UNVERIFIED||
|[specs/journeys.yaml](../../../specs/journeys.yaml)|Lower-level functional specification|47|571|FAIL|M01 M02 M03|
|[specs/journeys/back-from-quoridor.feature](../../../specs/journeys/back-from-quoridor.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/journeys/battleship-game.feature](../../../specs/journeys/battleship-game.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/journeys/chess-puzzle-history.feature](../../../specs/journeys/chess-puzzle-history.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/journeys/connect-four-game.feature](../../../specs/journeys/connect-four-game.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/journeys/critical-journeys.feature](../../../specs/journeys/critical-journeys.feature)|Story-based behavioral specification|1|9|FAIL|X02|
|[specs/journeys/every-screen-opening.feature](../../../specs/journeys/every-screen-opening.feature)|Story-based behavioral specification|1|1|FAIL|X04|
|[specs/journeys/first-opening.feature](../../../specs/journeys/first-opening.feature)|Story-based behavioral specification|1|1|FAIL|X04|
|[specs/journeys/game-journeys.openslo.yaml](../../../specs/journeys/game-journeys.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[specs/journeys/game-session.feature](../../../specs/journeys/game-session.feature)|Story-based behavioral specification|1|4|FAIL|U02 X01|
|[specs/journeys/hearts-first-trick.feature](../../../specs/journeys/hearts-first-trick.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/journeys/hearts-start.feature](../../../specs/journeys/hearts-start.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/journeys/join-and-offline.feature](../../../specs/journeys/join-and-offline.feature)|Story-based behavioral specification|1|3|FAIL|B03|
|[specs/journeys/light-cycles-start.feature](../../../specs/journeys/light-cycles-start.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/journeys/multiplayer-game.feature](../../../specs/journeys/multiplayer-game.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[specs/journeys/numberlink-packs.feature](../../../specs/journeys/numberlink-packs.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/journeys/pong-game.feature](../../../specs/journeys/pong-game.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/journeys/quoridor-game.feature](../../../specs/journeys/quoridor-game.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/journeys/recover-game-session.feature](../../../specs/journeys/recover-game-session.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/journeys/reopening.feature](../../../specs/journeys/reopening.feature)|Story-based behavioral specification|1|1|FAIL|X04|
|[specs/journeys/return-to-quoridor.feature](../../../specs/journeys/return-to-quoridor.feature)|Story-based behavioral specification|1|2|FAIL|X18|
|[specs/journeys/sokoban-packs.feature](../../../specs/journeys/sokoban-packs.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/journeys/ubiquitous-language.yml](../../../specs/journeys/ubiquitous-language.yml)|Supporting test infrastructure|0|65|FAIL|U03|
|[specs/journeys/using-the-tabs.openslo.yaml](../../../specs/journeys/using-the-tabs.openslo.yaml)|Lower-level functional specification|2|2|UNVERIFIED||
|[specs/journeys/word-tiles-start.feature](../../../specs/journeys/word-tiles-start.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/light-cycles/light-cycles-bots-and-modes.feature](../../../specs/light-cycles/light-cycles-bots-and-modes.feature)|Story-based behavioral specification|1|19|FAIL|X01|
|[specs/light-cycles/light-cycles-connection.feature](../../../specs/light-cycles/light-cycles-connection.feature)|Story-based behavioral specification|1|16|FAIL|X01|
|[specs/light-cycles/light-cycles-crashes.feature](../../../specs/light-cycles/light-cycles-crashes.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[specs/light-cycles/light-cycles-riders.feature](../../../specs/light-cycles/light-cycles-riders.feature)|Story-based behavioral specification|1|24|FAIL|X01|
|[specs/light-cycles/light-cycles-riding.feature](../../../specs/light-cycles/light-cycles-riding.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[specs/light-cycles/light-cycles-rounds.feature](../../../specs/light-cycles/light-cycles-rounds.feature)|Story-based behavioral specification|1|6|FAIL|B05 X01|
|[specs/light-cycles/light-cycles-smooth-riding.openslo.yaml](../../../specs/light-cycles/light-cycles-smooth-riding.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q04|
|[specs/light-cycles/light-cycles-victory.feature](../../../specs/light-cycles/light-cycles-victory.feature)|Story-based behavioral specification|1|15|FAIL|X01|
|[specs/light-cycles/ubiquitous-language.yml](../../../specs/light-cycles/ubiquitous-language.yml)|Supporting test infrastructure|0|61|UNVERIFIED||
|[specs/matchmaking/availability-and-details.feature](../../../specs/matchmaking/availability-and-details.feature)|Lower-level functional specification|1|10|FAIL|X01|
|[specs/matchmaking/being-matched.feature](../../../specs/matchmaking/being-matched.feature)|Lower-level functional specification|1|7|FAIL|X01|
|[specs/matchmaking/changing-ranges.feature](../../../specs/matchmaking/changing-ranges.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[specs/matchmaking/competing-waits.feature](../../../specs/matchmaking/competing-waits.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[specs/matchmaking/complete-groups.feature](../../../specs/matchmaking/complete-groups.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[specs/matchmaking/lasting-outcomes.feature](../../../specs/matchmaking/lasting-outcomes.feature)|Lower-level functional specification|1|6|FAIL|X01|
|[specs/matchmaking/pair-restrictions.feature](../../../specs/matchmaking/pair-restrictions.feature)|Lower-level functional specification|1|6|UNVERIFIED||
|[specs/matchmaking/rating-ranges.feature](../../../specs/matchmaking/rating-ranges.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[specs/matchmaking/search-identity.feature](../../../specs/matchmaking/search-identity.feature)|Lower-level functional specification|1|10|FAIL|X01|
|[specs/matchmaking/ubiquitous-language.yml](../../../specs/matchmaking/ubiquitous-language.yml)|Supporting test infrastructure|0|27|UNVERIFIED||
|[specs/matchmaking/waiting-for-a-match.feature](../../../specs/matchmaking/waiting-for-a-match.feature)|Lower-level functional specification|1|6|FAIL|X01|
|[specs/matchmaking/waits-after-time-away.feature](../../../specs/matchmaking/waits-after-time-away.feature)|Lower-level functional specification|1|11|FAIL|X01|
|[specs/numberlink/complete-and-edit.feature](../../../specs/numberlink/complete-and-edit.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/numberlink/draw-paths.feature](../../../specs/numberlink/draw-paths.feature)|Story-based behavioral specification|1|14|UNVERIFIED||
|[specs/numberlink/ubiquitous-language.yml](../../../specs/numberlink/ubiquitous-language.yml)|Supporting test infrastructure|0|14|UNVERIFIED||
|[specs/observatory/observatory-access.dmn](../../../specs/observatory/observatory-access.dmn)|Lower-level functional specification|1|6|FAIL|D01|
|[specs/observatory/online-now.feature](../../../specs/observatory/online-now.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/observatory/ubiquitous-language.yml](../../../specs/observatory/ubiquitous-language.yml)|Supporting test infrastructure|0|22|UNVERIFIED||
|[specs/observatory/watching-live.feature](../../../specs/observatory/watching-live.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[specs/pong/pong-local-play.feature](../../../specs/pong/pong-local-play.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/pong/pong-local-watch.feature](../../../specs/pong/pong-local-watch.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/pong/pong-scoring.feature](../../../specs/pong/pong-scoring.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[specs/pong/pong-shared-control.feature](../../../specs/pong/pong-shared-control.feature)|Story-based behavioral specification|1|16|FAIL|X01|
|[specs/pong/pong-smooth-play.openslo.yaml](../../../specs/pong/pong-smooth-play.openslo.yaml)|Lower-level functional specification|5|6|FAIL|Q04|
|[specs/pong/ubiquitous-language.yml](../../../specs/pong/ubiquitous-language.yml)|Supporting test infrastructure|0|26|UNVERIFIED||
|[specs/product.machine.json](../../../specs/product.machine.json)|Lower-level functional specification|1|1183|FAIL|M01 M02|
|[specs/profile/account-deletion.feature](../../../specs/profile/account-deletion.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[specs/profile/apple-sign-in.feature](../../../specs/profile/apple-sign-in.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/profile/devices.feature](../../../specs/profile/devices.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/profile/finding-a-person.feature](../../../specs/profile/finding-a-person.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/profile/finish-signing-in.feature](../../../specs/profile/finish-signing-in.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/profile/offline-sign-in.feature](../../../specs/profile/offline-sign-in.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/profile/offline-username.feature](../../../specs/profile/offline-username.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/profile/personal-data-export.feature](../../../specs/profile/personal-data-export.feature)|Story-based behavioral specification|1|13|FAIL|B05 X01 X06|
|[specs/profile/personal-data-retention.feature](../../../specs/profile/personal-data-retention.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/profile/privacy-access.dmn](../../../specs/profile/privacy-access.dmn)|Lower-level functional specification|1|24|FAIL|D01|
|[specs/profile/privacy-requests.openslo.yaml](../../../specs/profile/privacy-requests.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01|
|[specs/profile/profile-audience.dmn](../../../specs/profile/profile-audience.dmn)|Lower-level functional specification|1|432|UNVERIFIED||
|[specs/profile/profile-defaults.feature](../../../specs/profile/profile-defaults.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/profile/profile-edit.feature](../../../specs/profile/profile-edit.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/profile/sessions.feature](../../../specs/profile/sessions.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/profile/sign-in-abandoned.feature](../../../specs/profile/sign-in-abandoned.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/profile/sign-in-methods.feature](../../../specs/profile/sign-in-methods.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/profile/sign-in.feature](../../../specs/profile/sign-in.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/profile/ubiquitous-language.yml](../../../specs/profile/ubiquitous-language.yml)|Supporting test infrastructure|0|56|FAIL|U03|
|[specs/profile/username-rules.feature](../../../specs/profile/username-rules.feature)|Story-based behavioral specification|1|17|UNVERIFIED||
|[specs/puzzles/author-drafts.feature](../../../specs/puzzles/author-drafts.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/puzzles/author-packs.feature](../../../specs/puzzles/author-packs.feature)|Story-based behavioral specification|1|8|FAIL|X15|
|[specs/puzzles/edit-draft-history.feature](../../../specs/puzzles/edit-draft-history.feature)|Story-based behavioral specification|1|16|UNVERIFIED||
|[specs/puzzles/edition-rules.feature](../../../specs/puzzles/edition-rules.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/puzzles/keep-attempts.feature](../../../specs/puzzles/keep-attempts.feature)|Story-based behavioral specification|1|16|FAIL|X01 X15|
|[specs/puzzles/offline-work.feature](../../../specs/puzzles/offline-work.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[specs/puzzles/pack-progression.feature](../../../specs/puzzles/pack-progression.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[specs/puzzles/playtest-drafts.feature](../../../specs/puzzles/playtest-drafts.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/puzzles/publication-recovery.feature](../../../specs/puzzles/publication-recovery.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/puzzles/publish-packs.feature](../../../specs/puzzles/publish-packs.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[specs/puzzles/publish-puzzles.feature](../../../specs/puzzles/publish-puzzles.feature)|Story-based behavioral specification|1|12|FAIL|X15|
|[specs/puzzles/puzzle-content-access.dmn](../../../specs/puzzles/puzzle-content-access.dmn)|Lower-level functional specification|1|36|UNVERIFIED||
|[specs/puzzles/ubiquitous-language.yml](../../../specs/puzzles/ubiquitous-language.yml)|Supporting test infrastructure|0|33|UNVERIFIED||
|[specs/quoridor/learning-quoridor.feature](../../../specs/quoridor/learning-quoridor.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/quoridor/quoridor-accessibility.feature](../../../specs/quoridor/quoridor-accessibility.feature)|Story-based behavioral specification|1|5|FAIL|X01 X14|
|[specs/quoridor/quoridor-bots.feature](../../../specs/quoridor/quoridor-bots.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/quoridor/quoridor-health.feature](../../../specs/quoridor/quoridor-health.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/quoridor/quoridor-modes.feature](../../../specs/quoridor/quoridor-modes.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[specs/quoridor/quoridor-movement.feature](../../../specs/quoridor/quoridor-movement.feature)|Story-based behavioral specification|1|18|FAIL|X01 X14|
|[specs/quoridor/quoridor-objectives.feature](../../../specs/quoridor/quoridor-objectives.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/quoridor/quoridor-walls.feature](../../../specs/quoridor/quoridor-walls.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[specs/quoridor/ubiquitous-language.yml](../../../specs/quoridor/ubiquitous-language.yml)|Supporting test infrastructure|0|32|UNVERIFIED||
|[specs/room/match-clock.feature](../../../specs/room/match-clock.feature)|Lower-level functional specification|1|14|UNVERIFIED||
|[specs/room/match-recovery.feature](../../../specs/room/match-recovery.feature)|Lower-level functional specification|1|5|UNVERIFIED||
|[specs/room/ownership.feature](../../../specs/room/ownership.feature)|Lower-level functional specification|1|7|UNVERIFIED||
|[specs/room/presence.feature](../../../specs/room/presence.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[specs/room/tally.feature](../../../specs/room/tally.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[specs/room/ubiquitous-language.yml](../../../specs/room/ubiquitous-language.yml)|Supporting test infrastructure|0|27|FAIL|U03|
|[specs/runtime/accessibility.feature](../../../specs/runtime/accessibility.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/runtime/always-reachable.openslo.yaml](../../../specs/runtime/always-reachable.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01 Q05|
|[specs/runtime/app-addresses.feature](../../../specs/runtime/app-addresses.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/runtime/app-shell.feature](../../../specs/runtime/app-shell.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/runtime/app-updates.feature](../../../specs/runtime/app-updates.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[specs/runtime/availability.openslo.yaml](../../../specs/runtime/availability.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[specs/runtime/background-work.openslo.yaml](../../../specs/runtime/background-work.openslo.yaml)|Lower-level functional specification|5|5|FAIL|Q01 Q05|
|[specs/runtime/changes-reach-everyone.openslo.yaml](../../../specs/runtime/changes-reach-everyone.openslo.yaml)|Lower-level functional specification|19|19|FAIL|Q01|
|[specs/runtime/connected-services.feature](../../../specs/runtime/connected-services.feature)|Story-based behavioral specification|1|1|FAIL|B01|
|[specs/runtime/connection-continuity.feature](../../../specs/runtime/connection-continuity.feature)|Story-based behavioral specification|1|11|FAIL|X19|
|[specs/runtime/connection-restore.feature](../../../specs/runtime/connection-restore.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/runtime/data-copies.feature](../../../specs/runtime/data-copies.feature)|Story-based behavioral specification|1|1|FAIL|X10|
|[specs/runtime/data-copies.openslo.yaml](../../../specs/runtime/data-copies.openslo.yaml)|Lower-level functional specification|2|2|FAIL|Q01 Q05|
|[specs/runtime/declared-environment.feature](../../../specs/runtime/declared-environment.feature)|Story-based behavioral specification|1|1|FAIL|B01|
|[specs/runtime/device-layouts.feature](../../../specs/runtime/device-layouts.feature)|Story-based behavioral specification|1|3|FAIL|X05|
|[specs/runtime/environment-release.feature](../../../specs/runtime/environment-release.feature)|Non-BDD test|1|7|FAIL|X03|
|[specs/runtime/healthy-devices.openslo.yaml](../../../specs/runtime/healthy-devices.openslo.yaml)|Lower-level functional specification|5|5|FAIL|Q01|
|[specs/runtime/heard-moments.feature](../../../specs/runtime/heard-moments.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[specs/runtime/interface-sound.feature](../../../specs/runtime/interface-sound.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/runtime/interrupted-preference.feature](../../../specs/runtime/interrupted-preference.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/runtime/legal-documents.feature](../../../specs/runtime/legal-documents.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/runtime/local-play.feature](../../../specs/runtime/local-play.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/runtime/offline-open.feature](../../../specs/runtime/offline-open.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/runtime/outside-services.openslo.yaml](../../../specs/runtime/outside-services.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[specs/runtime/privacy-retention.feature](../../../specs/runtime/privacy-retention.feature)|Story-based behavioral specification|1|7|FAIL|U02 X01|
|[specs/runtime/reaching-the-app.feature](../../../specs/runtime/reaching-the-app.feature)|Story-based behavioral specification|1|4|FAIL|X13|
|[specs/runtime/reopen-sokoban-position.feature](../../../specs/runtime/reopen-sokoban-position.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/runtime/request-records.feature](../../../specs/runtime/request-records.feature)|Story-based behavioral specification|1|7|FAIL|B01 X07|
|[specs/runtime/request-speed.openslo.yaml](../../../specs/runtime/request-speed.openslo.yaml)|Lower-level functional specification|5|5|FAIL|Q01|
|[specs/runtime/request-success.openslo.yaml](../../../specs/runtime/request-success.openslo.yaml)|Lower-level functional specification|2|2|FAIL|Q01|
|[specs/runtime/responsive-screens.openslo.yaml](../../../specs/runtime/responsive-screens.openslo.yaml)|Lower-level functional specification|9|9|FAIL|Q01|
|[specs/runtime/serving-people.feature](../../../specs/runtime/serving-people.feature)|Story-based behavioral specification|1|6|FAIL|B01 X08|
|[specs/runtime/settings.feature](../../../specs/runtime/settings.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/runtime/sound-volume.feature](../../../specs/runtime/sound-volume.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/runtime/starting-the-app.openslo.yaml](../../../specs/runtime/starting-the-app.openslo.yaml)|Lower-level functional specification|6|6|FAIL|Q01|
|[specs/runtime/stored-files.feature](../../../specs/runtime/stored-files.feature)|Story-based behavioral specification|1|2|FAIL|X10|
|[specs/runtime/team-tools.openslo.yaml](../../../specs/runtime/team-tools.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[specs/runtime/ubiquitous-language.yml](../../../specs/runtime/ubiquitous-language.yml)|Supporting test infrastructure|0|70|FAIL|U03|
|[specs/runtime/unusable-device-data.feature](../../../specs/runtime/unusable-device-data.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[specs/runtime/voluntary-offline.feature](../../../specs/runtime/voluntary-offline.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/sokoban/build-boards.feature](../../../specs/sokoban/build-boards.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/sokoban/check-boards.feature](../../../specs/sokoban/check-boards.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[specs/sokoban/complete-puzzles.feature](../../../specs/sokoban/complete-puzzles.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/sokoban/move-and-push.feature](../../../specs/sokoban/move-and-push.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/sokoban/place-pieces.feature](../../../specs/sokoban/place-pieces.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[specs/sokoban/publish-sokoban-puzzles.feature](../../../specs/sokoban/publish-sokoban-puzzles.feature)|Story-based behavioral specification|1|20|FAIL|X01|
|[specs/sokoban/starter-pack.feature](../../../specs/sokoban/starter-pack.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/sokoban/ubiquitous-language.yml](../../../specs/sokoban/ubiquitous-language.yml)|Supporting test infrastructure|0|42|UNVERIFIED||
|[specs/sokoban/undo-and-redo-moves.feature](../../../specs/sokoban/undo-and-redo-moves.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/sokoban/warehouse-packs.feature](../../../specs/sokoban/warehouse-packs.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/spaces/deleted-account-spaces.feature](../../../specs/spaces/deleted-account-spaces.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/spaces/hosting-limit.dmn](../../../specs/spaces/hosting-limit.dmn)|Lower-level functional specification|1|12|UNVERIFIED||
|[specs/spaces/live-updates.feature](../../../specs/spaces/live-updates.feature)|Story-based behavioral specification|1|4|FAIL|B01 X09|
|[specs/spaces/space-add-person.feature](../../../specs/spaces/space-add-person.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[specs/spaces/space-connection-comes-and-goes.feature](../../../specs/spaces/space-connection-comes-and-goes.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/spaces/space-device-control.feature](../../../specs/spaces/space-device-control.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/spaces/space-disconnect-reconnect.feature](../../../specs/spaces/space-disconnect-reconnect.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/spaces/space-friend-join.feature](../../../specs/spaces/space-friend-join.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/spaces/space-guest-host.feature](../../../specs/spaces/space-guest-host.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/spaces/space-guest-leave.feature](../../../specs/spaces/space-guest-leave.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/spaces/space-guest-link-join.feature](../../../specs/spaces/space-guest-link-join.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/spaces/space-host-leaves.feature](../../../specs/spaces/space-host-leaves.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/spaces/space-host-limit.feature](../../../specs/spaces/space-host-limit.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/spaces/space-idle.feature](../../../specs/spaces/space-idle.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/spaces/space-interruption-recovery.feature](../../../specs/spaces/space-interruption-recovery.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[specs/spaces/space-invite-reach.dmn](../../../specs/spaces/space-invite-reach.dmn)|Lower-level functional specification|1|36|UNVERIFIED||
|[specs/spaces/space-leave-without-host.feature](../../../specs/spaces/space-leave-without-host.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/spaces/space-lifecycle.feature](../../../specs/spaces/space-lifecycle.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[specs/spaces/space-links.feature](../../../specs/spaces/space-links.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[specs/spaces/space-live-presence.feature](../../../specs/spaces/space-live-presence.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/spaces/space-needs-connection.feature](../../../specs/spaces/space-needs-connection.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[specs/spaces/space-offline-devices.feature](../../../specs/spaces/space-offline-devices.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/spaces/space-one-person-many-devices.feature](../../../specs/spaces/space-one-person-many-devices.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[specs/spaces/space-presence-navigation.feature](../../../specs/spaces/space-presence-navigation.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[specs/spaces/space-remove-person.feature](../../../specs/spaces/space-remove-person.feature)|Story-based behavioral specification|1|11|FAIL|X01|
|[specs/spaces/space-rename.feature](../../../specs/spaces/space-rename.feature)|Story-based behavioral specification|1|18|UNVERIFIED||
|[specs/spaces/space-roles.dmn](../../../specs/spaces/space-roles.dmn)|Lower-level functional specification|1|108|FAIL|D01|
|[specs/spaces/space-start.feature](../../../specs/spaces/space-start.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[specs/spaces/space-stop.feature](../../../specs/spaces/space-stop.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[specs/spaces/space-unreachable.feature](../../../specs/spaces/space-unreachable.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[specs/spaces/spaces-and-live-updates.openslo.yaml](../../../specs/spaces/spaces-and-live-updates.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01 Q05|
|[specs/spaces/spaces.feature](../../../specs/spaces/spaces.feature)|Story-based behavioral specification|1|1|FAIL|B01 X09|
|[specs/spaces/ubiquitous-language.yml](../../../specs/spaces/ubiquitous-language.yml)|Supporting test infrastructure|0|55|FAIL|U03|
|[specs/sync-engine/a-long-time-offline.feature](../../../specs/sync-engine/a-long-time-offline.feature)|Lower-level functional specification|1|1|UNVERIFIED||
|[specs/sync-engine/checked-notes.feature](../../../specs/sync-engine/checked-notes.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[specs/sync-engine/note-conflicts.feature](../../../specs/sync-engine/note-conflicts.feature)|Lower-level functional specification|1|5|UNVERIFIED||
|[specs/sync-engine/note-deleting.feature](../../../specs/sync-engine/note-deleting.feature)|Lower-level functional specification|1|3|UNVERIFIED||
|[specs/sync-engine/note-delivery.openslo.yaml](../../../specs/sync-engine/note-delivery.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[specs/sync-engine/note-refused-edits.feature](../../../specs/sync-engine/note-refused-edits.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[specs/sync-engine/note-writing.feature](../../../specs/sync-engine/note-writing.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[specs/sync-engine/notes-across-app-updates.feature](../../../specs/sync-engine/notes-across-app-updates.feature)|Lower-level functional specification|1|7|UNVERIFIED||
|[specs/sync-engine/notes-across-devices.feature](../../../specs/sync-engine/notes-across-devices.feature)|Lower-level functional specification|1|1|UNVERIFIED||
|[specs/sync-engine/notes-after-a-crash.feature](../../../specs/sync-engine/notes-after-a-crash.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[specs/sync-engine/notes-arrive-quickly.feature](../../../specs/sync-engine/notes-arrive-quickly.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[specs/sync-engine/notes-offline.feature](../../../specs/sync-engine/notes-offline.feature)|Lower-level functional specification|1|4|UNVERIFIED||
|[specs/sync-engine/notes-saved-once.feature](../../../specs/sync-engine/notes-saved-once.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[specs/sync-engine/online-only-actions.feature](../../../specs/sync-engine/online-only-actions.feature)|Lower-level functional specification|1|3|UNVERIFIED||
|[specs/sync-engine/shared-space-membership.feature](../../../specs/sync-engine/shared-space-membership.feature)|Lower-level functional specification|1|7|FAIL|X01|
|[specs/sync-engine/ubiquitous-language.yml](../../../specs/sync-engine/ubiquitous-language.yml)|Supporting test infrastructure|0|49|FAIL|U03|
|[specs/synthetic-population/choose-a-game.feature](../../../specs/synthetic-population/choose-a-game.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[specs/synthetic-population/control-panel.feature](../../../specs/synthetic-population/control-panel.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[specs/synthetic-population/daily-rhythm.feature](../../../specs/synthetic-population/daily-rhythm.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[specs/synthetic-population/finding-opponents.feature](../../../specs/synthetic-population/finding-opponents.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[specs/synthetic-population/human-like-play.feature](../../../specs/synthetic-population/human-like-play.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[specs/synthetic-population/observatory.feature](../../../specs/synthetic-population/observatory.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/synthetic-population/playing-pong.feature](../../../specs/synthetic-population/playing-pong.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[specs/synthetic-population/recognizing-synthetic-users.feature](../../../specs/synthetic-population/recognizing-synthetic-users.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[specs/synthetic-population/synthetic-population-access.dmn](../../../specs/synthetic-population/synthetic-population-access.dmn)|Lower-level functional specification|1|10|FAIL|D01|
|[specs/synthetic-population/synthetic-user-continuity.feature](../../../specs/synthetic-population/synthetic-user-continuity.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/synthetic-population/synthetic-user-personas.feature](../../../specs/synthetic-population/synthetic-user-personas.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/synthetic-population/synthetic-user-sign-in.feature](../../../specs/synthetic-population/synthetic-user-sign-in.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/synthetic-population/synthetic-users-play-each-other.feature](../../../specs/synthetic-population/synthetic-users-play-each-other.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[specs/synthetic-population/ubiquitous-language.yml](../../../specs/synthetic-population/ubiquitous-language.yml)|Supporting test infrastructure|0|52|UNVERIFIED||
|[specs/ubiquitous-language.yml](../../../specs/ubiquitous-language.yml)|Supporting test infrastructure|0|9|UNVERIFIED||
|[specs/word-tiles/ubiquitous-language.yml](../../../specs/word-tiles/ubiquitous-language.yml)|Supporting test infrastructure|0|34|UNVERIFIED||
|[specs/word-tiles/word-tiles-challenges.feature](../../../specs/word-tiles/word-tiles-challenges.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[specs/word-tiles/word-tiles-endings.feature](../../../specs/word-tiles/word-tiles-endings.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/word-tiles/word-tiles-racks.feature](../../../specs/word-tiles/word-tiles-racks.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[specs/word-tiles/word-tiles-scores.feature](../../../specs/word-tiles/word-tiles-scores.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[specs/word-tiles/word-tiles-turns.feature](../../../specs/word-tiles/word-tiles-turns.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[specs/word-tiles/word-tiles-words.feature](../../../specs/word-tiles/word-tiles-words.feature)|Story-based behavioral specification|1|7|FAIL|X01|
