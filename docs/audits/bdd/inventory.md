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

`product/developer-tools/release-gate-harness/scripts/spec-packages.ts` enumerates owners and shared and external steps. `product/developer-tools/test-world-harness/scripts/spec-sources.ts` and `test-spec.ts:291–358` select and generate stubs. `platform/spec-languages/gherkin-shared/src/parse.ts` expands Cucumber input. `registry.ts` selects expressions, transforms values and chooses worlds and variants. `platform/spec-languages/gherkin-server/src/bun-test.ts:59–78,126–205,231` executes the ordered steps, records failure context and disposes the world. It matches on text. Six context clauses use When handlers, two use Then handlers and three outcomes use Given or When handlers. The shared generic Step handles 103 occurrences. Keyword mismatch alone cannot determine semantic correctness.

The repository's 3,278 package-level scenario references include 48 journey examples twice. Deduplication by path and example line gives 3,230. The fast set has 405 features with 3,187 examples, 18 decisions and six objective files. All 1,294 expected source slices across those 429 paths were assigned once. Expansion gives 7,023 fast feature instances, of which 4,923 belong to the shared Games harness. 16 features with 43 examples are synthetic only. Health registration covers 37 features and 91 examples, release registration covers 26 and 48. These intersect. The live and release counts are registration scope before environment selection. See `apps/stack/scripts/health-hosts.ts:24`, `health-scope.ts`, `health-stubs.ts` and `release-selection.ts`. No live endpoint was exercised by the audit.

## All files

The final column links findings through their IDs. “Items” means expanded examples, decision inputs, SLO target checks, transitions, route steps, terms or manifest entries as appropriate. File verdicts aggregate contained issues. Support issues have their own verdicts.

|Path|Role|Units|Items|Verdict|IDs|
|---|---|---:|---:|---|---|
|[product/auth/specs/at-google-and-apple.feature](../../../product/auth/specs/at-google-and-apple.feature)|Lower-level functional specification|1|11|UNVERIFIED||
|[product/auth/specs/matching-accounts.feature](../../../product/auth/specs/matching-accounts.feature)|Lower-level functional specification|1|8|FAIL|B05|
|[product/auth/specs/provider-trouble.feature](../../../product/auth/specs/provider-trouble.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[product/auth/specs/sign-in-ends.feature](../../../product/auth/specs/sign-in-ends.feature)|Lower-level functional specification|1|4|UNVERIFIED||
|[product/auth/specs/sign-in-link.feature](../../../product/auth/specs/sign-in-link.feature)|Lower-level functional specification|1|10|FAIL|B05 X01|
|[product/auth/specs/sign-in-methods.feature](../../../product/auth/specs/sign-in-methods.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[product/auth/specs/sign-in.feature](../../../product/auth/specs/sign-in.feature)|Story-based behavioral specification|1|6|FAIL|B01 X12|
|[product/auth/specs/signing-in.openslo.yaml](../../../product/auth/specs/signing-in.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[product/auth/specs/stolen-sign-ins.feature](../../../product/auth/specs/stolen-sign-ins.feature)|Lower-level functional specification|1|4|UNVERIFIED||
|[product/auth/specs/ubiquitous-language.yml](../../../product/auth/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|34|FAIL|U03|
|[product/games/battleship/specs/battleship-accessibility.feature](../../../product/games/battleship/specs/battleship-accessibility.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[product/games/battleship/specs/battleship-bots.feature](../../../product/games/battleship/specs/battleship-bots.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/games/battleship/specs/battleship-fleet-placement.feature](../../../product/games/battleship/specs/battleship-fleet-placement.feature)|Story-based behavioral specification|1|18|FAIL|X01|
|[product/games/battleship/specs/battleship-health.feature](../../../product/games/battleship/specs/battleship-health.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/battleship/specs/battleship-hidden-fleets.feature](../../../product/games/battleship/specs/battleship-hidden-fleets.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/games/battleship/specs/battleship-shots.feature](../../../product/games/battleship/specs/battleship-shots.feature)|Story-based behavioral specification|1|12|FAIL|X01 X14|
|[product/games/battleship/specs/battleship-sinking.feature](../../../product/games/battleship/specs/battleship-sinking.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[product/games/battleship/specs/battleship-start.feature](../../../product/games/battleship/specs/battleship-start.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/games/battleship/specs/ubiquitous-language.yml](../../../product/games/battleship/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|31|UNVERIFIED||
|[product/billing/specs/access.dmn](../../../product/billing/specs/access.dmn)|Lower-level functional specification|1|108|FAIL|D01|
|[product/billing/specs/billing-access-per-person.feature](../../../product/billing/specs/billing-access-per-person.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[product/billing/specs/billing-offline-grace.feature](../../../product/billing/specs/billing-offline-grace.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/billing/specs/subscription-offer-details.feature](../../../product/billing/specs/subscription-offer-details.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/billing/specs/subscription-offer.feature](../../../product/billing/specs/subscription-offer.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[product/billing/specs/billing-portal.feature](../../../product/billing/specs/billing-portal.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/billing/specs/cancellation-feedback.feature](../../../product/billing/specs/cancellation-feedback.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[product/billing/specs/deleted-account-payments.feature](../../../product/billing/specs/deleted-account-payments.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/billing/specs/expired-card.feature](../../../product/billing/specs/expired-card.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/billing/specs/free-trial.feature](../../../product/billing/specs/free-trial.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/billing/specs/grace-ends.feature](../../../product/billing/specs/grace-ends.feature)|Story-based behavioral specification|1|7|FAIL|B05|
|[product/billing/specs/subscription-cancellation.feature](../../../product/billing/specs/subscription-cancellation.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/billing/specs/subscription-interval-switch.feature](../../../product/billing/specs/subscription-interval-switch.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/billing/specs/subscription-recovery.openslo.yaml](../../../product/billing/specs/subscription-recovery.openslo.yaml)|Lower-level functional specification|4|4|FAIL|Q01 Q05|
|[product/billing/specs/subscription-renewal.feature](../../../product/billing/specs/subscription-renewal.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/billing/specs/open-provider-pages.feature](../../../product/billing/specs/open-provider-pages.feature)|Story-based behavioral specification|1|2|FAIL|X18|
|[product/billing/specs/payment-failures.feature](../../../product/billing/specs/payment-failures.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/billing/specs/payment-provider-switch.feature](../../../product/billing/specs/payment-provider-switch.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[product/billing/specs/payments.feature](../../../product/billing/specs/payments.feature)|Story-based behavioral specification|1|2|FAIL|B01 X11|
|[product/billing/specs/payments.openslo.yaml](../../../product/billing/specs/payments.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01 Q05|
|[product/billing/specs/subscription-credit.feature](../../../product/billing/specs/subscription-credit.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/billing/specs/refunds.feature](../../../product/billing/specs/refunds.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/billing/specs/subscribe.feature](../../../product/billing/specs/subscribe.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/billing/specs/ubiquitous-language.yml](../../../product/billing/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|47|FAIL|U03|
|[product/billing/specs/unreachable-payment-provider.feature](../../../product/billing/specs/unreachable-payment-provider.feature)|Story-based behavioral specification|1|4|FAIL|B05|
|[product/games/chess/specs/board-accessibility.feature](../../../product/games/chess/specs/board-accessibility.feature)|Lower-level functional specification|1|31|FAIL|X01|
|[product/games/chess/specs/board-annotations.feature](../../../product/games/chess/specs/board-annotations.feature)|Lower-level functional specification|1|27|UNVERIFIED||
|[product/games/chess/specs/board-authority.feature](../../../product/games/chess/specs/board-authority.feature)|Lower-level functional specification|1|24|FAIL|X01|
|[product/games/chess/specs/board-black-promotion.feature](../../../product/games/chess/specs/board-black-promotion.feature)|Lower-level functional specification|1|25|UNVERIFIED||
|[product/games/chess/specs/board-feedback.feature](../../../product/games/chess/specs/board-feedback.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[product/games/chess/specs/board-independence.feature](../../../product/games/chess/specs/board-independence.feature)|Lower-level functional specification|1|14|UNVERIFIED||
|[product/games/chess/specs/board-interaction.feature](../../../product/games/chess/specs/board-interaction.feature)|Lower-level functional specification|1|39|FAIL|X01|
|[product/games/chess/specs/board-motion.feature](../../../product/games/chess/specs/board-motion.feature)|Lower-level functional specification|1|17|UNVERIFIED||
|[product/games/chess/specs/board-opening.feature](../../../product/games/chess/specs/board-opening.feature)|Lower-level functional specification|1|7|UNVERIFIED||
|[product/games/chess/specs/board-options.feature](../../../product/games/chess/specs/board-options.feature)|Lower-level functional specification|1|38|FAIL|X01|
|[product/games/chess/specs/board-premoves.feature](../../../product/games/chess/specs/board-premoves.feature)|Lower-level functional specification|1|21|UNVERIFIED||
|[product/games/chess/specs/board-promotion.feature](../../../product/games/chess/specs/board-promotion.feature)|Lower-level functional specification|1|6|UNVERIFIED||
|[product/games/chess/specs/board-sound.feature](../../../product/games/chess/specs/board-sound.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[product/games/chess/specs/board-special-moves.feature](../../../product/games/chess/specs/board-special-moves.feature)|Lower-level functional specification|1|25|FAIL|X01|
|[product/games/chess/specs/ubiquitous-language.yml](../../../product/games/chess/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|70|UNVERIFIED||
|[product/games/chess/specs/assistant-observation.dmn](../../../product/games/chess/specs/assistant-observation.dmn)|Lower-level functional specification|1|96|UNVERIFIED||
|[product/games/chess/specs/game-session-board.feature](../../../product/games/chess/specs/game-session-board.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/games/chess/specs/game-session-chess-rules.feature](../../../product/games/chess/specs/game-session-chess-rules.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/games/chess/specs/game-session-material.feature](../../../product/games/chess/specs/game-session-material.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/games/chess/specs/game-session-play.feature](../../../product/games/chess/specs/game-session-play.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/games/chess/specs/game-session-position-draws.feature](../../../product/games/chess/specs/game-session-position-draws.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/games/chess/specs/lichess-file.feature](../../../product/games/chess/specs/lichess-file.feature)|Story-based behavioral specification|1|2|FAIL|B04|
|[product/games/chess/specs/multiplayer-accessibility.feature](../../../product/games/chess/specs/multiplayer-accessibility.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/chess/specs/multiplayer-clock.feature](../../../product/games/chess/specs/multiplayer-clock.feature)|Story-based behavioral specification|1|1|FAIL|U02|
|[product/games/chess/specs/multiplayer-flip-board.feature](../../../product/games/chess/specs/multiplayer-flip-board.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[product/games/chess/specs/multiplayer-game-record.feature](../../../product/games/chess/specs/multiplayer-game-record.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/chess/specs/play-multiplayer-chess.feature](../../../product/games/chess/specs/play-multiplayer-chess.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/games/chess/specs/puzzle-accessibility.feature](../../../product/games/chess/specs/puzzle-accessibility.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/games/chess/specs/puzzle-assistant-accessibility.feature](../../../product/games/chess/specs/puzzle-assistant-accessibility.feature)|Story-based behavioral specification|1|5|FAIL|U01|
|[product/games/chess/specs/puzzle-assistant-context.feature](../../../product/games/chess/specs/puzzle-assistant-context.feature)|Story-based behavioral specification|1|11|FAIL|X16|
|[product/games/chess/specs/puzzle-assistant.feature](../../../product/games/chess/specs/puzzle-assistant.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/games/chess/specs/puzzle-controls.feature](../../../product/games/chess/specs/puzzle-controls.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/chess/specs/puzzle-feed.feature](../../../product/games/chess/specs/puzzle-feed.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/games/chess/specs/puzzle-objective.feature](../../../product/games/chess/specs/puzzle-objective.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/games/chess/specs/puzzle-refusals.feature](../../../product/games/chess/specs/puzzle-refusals.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/games/chess/specs/puzzle-review.feature](../../../product/games/chess/specs/puzzle-review.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/chess/specs/puzzle-sound.feature](../../../product/games/chess/specs/puzzle-sound.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/games/chess/specs/solve-chess-rules.feature](../../../product/games/chess/specs/solve-chess-rules.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[product/games/chess/specs/solve-flow.feature](../../../product/games/chess/specs/solve-flow.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/games/chess/specs/solve-move-rules.feature](../../../product/games/chess/specs/solve-move-rules.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/chess/specs/solve-show-solution.feature](../../../product/games/chess/specs/solve-show-solution.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/chess/specs/ubiquitous-language.yml](../../../product/games/chess/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|159|FAIL|U03 U04|
|[product/developer-tools/specs/conformance.yaml](../../../product/developer-tools/specs/conformance.yaml)|Supporting test infrastructure|0|157|FAIL|D01 D02 Q01 Q02 U03 X02 X05|
|[product/games/connect-four/specs/connect-four-accessibility.feature](../../../product/games/connect-four/specs/connect-four-accessibility.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[product/games/connect-four/specs/connect-four-bots.feature](../../../product/games/connect-four/specs/connect-four-bots.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/games/connect-four/specs/connect-four-health.feature](../../../product/games/connect-four/specs/connect-four-health.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/games/connect-four/specs/play-connect-four.feature](../../../product/games/connect-four/specs/play-connect-four.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[product/games/connect-four/specs/ubiquitous-language.yml](../../../product/games/connect-four/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|18|UNVERIFIED||
|[platform/db/specs/budgets.feature](../../../platform/db/specs/budgets.feature)|Lower-level functional specification|1|4|FAIL|B02|
|[platform/db/specs/execution.feature](../../../platform/db/specs/execution.feature)|Lower-level functional specification|1|10|FAIL|B02|
|[platform/db/specs/ownership.feature](../../../platform/db/specs/ownership.feature)|Lower-level functional specification|1|7|FAIL|B02|
|[platform/db/specs/persisted-interruption.feature](../../../platform/db/specs/persisted-interruption.feature)|Lower-level functional specification|1|10|FAIL|B02|
|[platform/db/specs/planning.feature](../../../platform/db/specs/planning.feature)|Lower-level functional specification|1|16|FAIL|B02|
|[platform/db/specs/retirement.feature](../../../platform/db/specs/retirement.feature)|Lower-level functional specification|1|10|FAIL|B02|
|[platform/db/specs/ubiquitous-language.yml](../../../platform/db/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|21|UNVERIFIED||
|[product/developer-tools/specs/checkpoints.feature](../../../product/developer-tools/specs/checkpoints.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[product/developer-tools/specs/data-notebook.feature](../../../product/developer-tools/specs/data-notebook.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[product/developer-tools/specs/release-check.feature](../../../product/developer-tools/specs/release-check.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/developer-tools/specs/test-world-views.feature](../../../product/developer-tools/specs/test-world-views.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/developer-tools/specs/ubiquitous-language.yml](../../../product/developer-tools/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|22|UNVERIFIED||
|[product/feedback/specs/attachments.feature](../../../product/feedback/specs/attachments.feature)|Story-based behavioral specification|1|17|UNVERIFIED||
|[product/feedback/specs/bug-report-accessibility.feature](../../../product/feedback/specs/bug-report-accessibility.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/feedback/specs/debug-info.feature](../../../product/feedback/specs/debug-info.feature)|Story-based behavioral specification|1|11|FAIL|B05|
|[product/feedback/specs/delivery.feature](../../../product/feedback/specs/delivery.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[product/feedback/specs/opening-a-bug-report.feature](../../../product/feedback/specs/opening-a-bug-report.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/feedback/specs/receiving-bug-reports.feature](../../../product/feedback/specs/receiving-bug-reports.feature)|Story-based behavioral specification|1|1|FAIL|X11|
|[product/feedback/specs/receiving-bug-reports.openslo.yaml](../../../product/feedback/specs/receiving-bug-reports.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[product/feedback/specs/reporting-a-bug-about-one-thing.feature](../../../product/feedback/specs/reporting-a-bug-about-one-thing.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[product/feedback/specs/reporting-a-bug.feature](../../../product/feedback/specs/reporting-a-bug.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[product/feedback/specs/screenshots.feature](../../../product/feedback/specs/screenshots.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/feedback/specs/sending-bug-reports.openslo.yaml](../../../product/feedback/specs/sending-bug-reports.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01|
|[product/feedback/specs/ubiquitous-language.yml](../../../product/feedback/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|29|UNVERIFIED||
|[product/friends/specs/deleted-account-friendships.feature](../../../product/friends/specs/deleted-account-friendships.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/friends/specs/friend-block.feature](../../../product/friends/specs/friend-block.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/friends/specs/friend-live-sounds.feature](../../../product/friends/specs/friend-live-sounds.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/friends/specs/friend-profile.feature](../../../product/friends/specs/friend-profile.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/friends/specs/friend-remove.feature](../../../product/friends/specs/friend-remove.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/friends/specs/friend-request-accept.feature](../../../product/friends/specs/friend-request-accept.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/friends/specs/friend-request-decline-cancel.feature](../../../product/friends/specs/friend-request-decline-cancel.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/friends/specs/friend-request-inbox.feature](../../../product/friends/specs/friend-request-inbox.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/friends/specs/friend-request-reach.dmn](../../../product/friends/specs/friend-request-reach.dmn)|Lower-level functional specification|1|72|UNVERIFIED||
|[product/friends/specs/friend-request-roles.dmn](../../../product/friends/specs/friend-request-roles.dmn)|Lower-level functional specification|1|18|UNVERIFIED||
|[product/friends/specs/friends-gates.feature](../../../product/friends/specs/friends-gates.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/friends/specs/friends-live-space.feature](../../../product/friends/specs/friends-live-space.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/friends/specs/friends-profile-changes.feature](../../../product/friends/specs/friends-profile-changes.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/friends/specs/inbox-items.feature](../../../product/friends/specs/inbox-items.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/friends/specs/offline-friend-request.feature](../../../product/friends/specs/offline-friend-request.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/friends/specs/people-search.feature](../../../product/friends/specs/people-search.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/friends/specs/relationships-after-time-away.feature](../../../product/friends/specs/relationships-after-time-away.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/friends/specs/social-needs-connection.feature](../../../product/friends/specs/social-needs-connection.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/friends/specs/ubiquitous-language.yml](../../../product/friends/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|45|FAIL|U03|
|[product/play/specs/daily-matched-game-limit.dmn](../../../product/play/specs/daily-matched-game-limit.dmn)|Lower-level functional specification|1|54|UNVERIFIED||
|[product/play/specs/daily-matched-game-limit.feature](../../../product/play/specs/daily-matched-game-limit.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/play/specs/daily-puzzle-limit.dmn](../../../product/play/specs/daily-puzzle-limit.dmn)|Lower-level functional specification|1|54|UNVERIFIED||
|[product/play/specs/deleted-account-progress.feature](../../../product/play/specs/deleted-account-progress.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/play/specs/finding-an-opponent-after-a-game-session.feature](../../../product/play/specs/finding-an-opponent-after-a-game-session.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[product/play/specs/finding-an-opponent-clock-choices.feature](../../../product/play/specs/finding-an-opponent-clock-choices.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[product/play/specs/finding-an-opponent-devices.feature](../../../product/play/specs/finding-an-opponent-devices.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/play/specs/finding-an-opponent-without-a-clock.feature](../../../product/play/specs/finding-an-opponent-without-a-clock.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/play/specs/finding-an-opponent.feature](../../../product/play/specs/finding-an-opponent.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[product/play/specs/four-seat-matchmaking.feature](../../../product/play/specs/four-seat-matchmaking.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/play/specs/game-choices.feature](../../../product/play/specs/game-choices.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/play/specs/game-history.feature](../../../product/play/specs/game-history.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[product/play/specs/game-session-access.dmn](../../../product/play/specs/game-session-access.dmn)|Lower-level functional specification|1|90|UNVERIFIED||
|[product/play/specs/game-session-access.feature](../../../product/play/specs/game-session-access.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[product/play/specs/game-session-accessibility.feature](../../../product/play/specs/game-session-accessibility.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/play/specs/game-session-away.feature](../../../product/play/specs/game-session-away.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[product/play/specs/game-session-blocking.feature](../../../product/play/specs/game-session-blocking.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[product/play/specs/game-session-cannot-win.feature](../../../product/play/specs/game-session-cannot-win.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[product/play/specs/game-session-clock.feature](../../../product/play/specs/game-session-clock.feature)|Story-based behavioral specification|1|11|FAIL|X01|
|[product/play/specs/game-session-completion.feature](../../../product/play/specs/game-session-completion.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[product/play/specs/game-session-connection.feature](../../../product/play/specs/game-session-connection.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[product/play/specs/game-session-creation.feature](../../../product/play/specs/game-session-creation.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[product/play/specs/game-session-delivery.openslo.yaml](../../../product/play/specs/game-session-delivery.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[product/play/specs/game-session-devices.feature](../../../product/play/specs/game-session-devices.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/play/specs/game-session-draw-offers.feature](../../../product/play/specs/game-session-draw-offers.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[product/play/specs/game-session-identity.feature](../../../product/play/specs/game-session-identity.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[product/play/specs/game-session-interruption.feature](../../../product/play/specs/game-session-interruption.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[product/play/specs/game-session-invitations.feature](../../../product/play/specs/game-session-invitations.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[product/play/specs/game-session-offline.feature](../../../product/play/specs/game-session-offline.feature)|Story-based behavioral specification|1|13|FAIL|U01|
|[product/play/specs/game-session-open-places.feature](../../../product/play/specs/game-session-open-places.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[product/play/specs/game-session-privacy.feature](../../../product/play/specs/game-session-privacy.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[product/play/specs/game-session-private-setup.feature](../../../product/play/specs/game-session-private-setup.feature)|Story-based behavioral specification|1|18|FAIL|X01|
|[product/play/specs/game-session-readiness.feature](../../../product/play/specs/game-session-readiness.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[product/play/specs/game-session-rematch.feature](../../../product/play/specs/game-session-rematch.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/play/specs/game-session-sides.feature](../../../product/play/specs/game-session-sides.feature)|Story-based behavioral specification|1|15|FAIL|X01|
|[product/play/specs/game-sessions.feature](../../../product/play/specs/game-sessions.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[product/play/specs/game-sound.feature](../../../product/play/specs/game-sound.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[product/play/specs/game-turns.feature](../../../product/play/specs/game-turns.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[product/play/specs/live-play.openslo.yaml](../../../product/play/specs/live-play.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01|
|[product/play/specs/matched-game-abort.feature](../../../product/play/specs/matched-game-abort.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[product/play/specs/matched-game-accessibility.feature](../../../product/play/specs/matched-game-accessibility.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[product/play/specs/matched-game-blocking.feature](../../../product/play/specs/matched-game-blocking.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/matched-game-cannot-win.feature](../../../product/play/specs/matched-game-cannot-win.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/matched-game-clock.feature](../../../product/play/specs/matched-game-clock.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/play/specs/matched-game-daily-clock.feature](../../../product/play/specs/matched-game-daily-clock.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/play/specs/matched-game-daily.feature](../../../product/play/specs/matched-game-daily.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[product/play/specs/matched-game-draw-offers.feature](../../../product/play/specs/matched-game-draw-offers.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[product/play/specs/matched-game-interruption.feature](../../../product/play/specs/matched-game-interruption.feature)|Story-based behavioral specification|1|16|UNVERIFIED||
|[product/play/specs/matched-game-low-on-time.feature](../../../product/play/specs/matched-game-low-on-time.feature)|Story-based behavioral specification|1|24|UNVERIFIED||
|[product/play/specs/matched-game-offline.feature](../../../product/play/specs/matched-game-offline.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[product/play/specs/matched-game-over.feature](../../../product/play/specs/matched-game-over.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/play/specs/matched-game-ownership.feature](../../../product/play/specs/matched-game-ownership.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/play/specs/matched-game-private-setup.feature](../../../product/play/specs/matched-game-private-setup.feature)|Story-based behavioral specification|1|21|FAIL|X01|
|[product/play/specs/matched-game-profile.feature](../../../product/play/specs/matched-game-profile.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/play/specs/matched-game-ratings.feature](../../../product/play/specs/matched-game-ratings.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[product/play/specs/matched-game-ready.openslo.yaml](../../../product/play/specs/matched-game-ready.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[product/play/specs/matched-game-record.feature](../../../product/play/specs/matched-game-record.feature)|Story-based behavioral specification|1|17|FAIL|X01|
|[product/play/specs/matched-game-recovery.feature](../../../product/play/specs/matched-game-recovery.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/play/specs/matched-game-rematch.feature](../../../product/play/specs/matched-game-rematch.feature)|Story-based behavioral specification|1|16|FAIL|X01|
|[product/play/specs/matched-game-result-notices.feature](../../../product/play/specs/matched-game-result-notices.feature)|Story-based behavioral specification|1|22|FAIL|X01|
|[product/play/specs/matched-game-results.feature](../../../product/play/specs/matched-game-results.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/play/specs/matched-game-review.feature](../../../product/play/specs/matched-game-review.feature)|Story-based behavioral specification|1|11|FAIL|X01|
|[product/play/specs/matched-game-rules-draw.feature](../../../product/play/specs/matched-game-rules-draw.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/play/specs/matched-game-sides.feature](../../../product/play/specs/matched-game-sides.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/matched-game-turn-notices.feature](../../../product/play/specs/matched-game-turn-notices.feature)|Story-based behavioral specification|1|18|FAIL|X01|
|[product/play/specs/matched-game-turn-reminders.feature](../../../product/play/specs/matched-game-turn-reminders.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[product/play/specs/matched-game-turns.feature](../../../product/play/specs/matched-game-turns.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[product/play/specs/matched-game-watch-access.dmn](../../../product/play/specs/matched-game-watch-access.dmn)|Lower-level functional specification|1|9|UNVERIFIED||
|[product/play/specs/matched-game-watchers.feature](../../../product/play/specs/matched-game-watchers.feature)|Story-based behavioral specification|1|21|FAIL|X01|
|[product/play/specs/matched-game-without-turns.feature](../../../product/play/specs/matched-game-without-turns.feature)|Story-based behavioral specification|1|36|FAIL|X01|
|[product/play/specs/multi-seat-games.feature](../../../product/play/specs/multi-seat-games.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/play/specs/multi-seat-recovery.feature](../../../product/play/specs/multi-seat-recovery.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/multi-seat-stand-ins.feature](../../../product/play/specs/multi-seat-stand-ins.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[product/play/specs/puzzle-accessibility.feature](../../../product/play/specs/puzzle-accessibility.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/play/specs/puzzle-adding-game-choice.feature](../../../product/play/specs/puzzle-adding-game-choice.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/play/specs/puzzle-adding.feature](../../../product/play/specs/puzzle-adding.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/play/specs/puzzle-attempt-resume.feature](../../../product/play/specs/puzzle-attempt-resume.feature)|Story-based behavioral specification|1|13|FAIL|X20 X21|
|[product/play/specs/puzzle-controls.feature](../../../product/play/specs/puzzle-controls.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[product/play/specs/puzzle-custom-play.feature](../../../product/play/specs/puzzle-custom-play.feature)|Story-based behavioral specification|1|1|FAIL|X01|
|[product/play/specs/puzzle-exhaust.feature](../../../product/play/specs/puzzle-exhaust.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/play/specs/puzzle-feed-gates.feature](../../../product/play/specs/puzzle-feed-gates.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/play/specs/puzzle-feed-sticks.feature](../../../product/play/specs/puzzle-feed-sticks.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[product/play/specs/puzzle-feed.feature](../../../product/play/specs/puzzle-feed.feature)|Story-based behavioral specification|1|22|FAIL|X21|
|[product/play/specs/puzzle-file-checking.feature](../../../product/play/specs/puzzle-file-checking.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[product/play/specs/puzzle-file-leaving.feature](../../../product/play/specs/puzzle-file-leaving.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/play/specs/puzzle-file-reuse.feature](../../../product/play/specs/puzzle-file-reuse.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/play/specs/puzzle-file-saving.feature](../../../product/play/specs/puzzle-file-saving.feature)|Story-based behavioral specification|1|17|UNVERIFIED||
|[product/play/specs/puzzle-guest-carryover.feature](../../../product/play/specs/puzzle-guest-carryover.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/puzzle-guest-play.feature](../../../product/play/specs/puzzle-guest-play.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/play/specs/puzzle-interruption-recovery.feature](../../../product/play/specs/puzzle-interruption-recovery.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/play/specs/puzzle-late-watcher.feature](../../../product/play/specs/puzzle-late-watcher.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/puzzle-limit-usage.feature](../../../product/play/specs/puzzle-limit-usage.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/play/specs/puzzle-limits-by-kind.feature](../../../product/play/specs/puzzle-limits-by-kind.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/play/specs/puzzle-link.feature](../../../product/play/specs/puzzle-link.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/play/specs/puzzle-load-controls.feature](../../../product/play/specs/puzzle-load-controls.feature)|Story-based behavioral specification|1|24|FAIL|X01|
|[product/play/specs/puzzle-load-progress.feature](../../../product/play/specs/puzzle-load-progress.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/play/specs/puzzle-load-updates.feature](../../../product/play/specs/puzzle-load-updates.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/play/specs/puzzle-loading-return.feature](../../../product/play/specs/puzzle-loading-return.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/play/specs/puzzle-management-access.dmn](../../../product/play/specs/puzzle-management-access.dmn)|Lower-level functional specification|1|4|UNVERIFIED||
|[product/play/specs/puzzle-matched-play.feature](../../../product/play/specs/puzzle-matched-play.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/play/specs/puzzle-objective.feature](../../../product/play/specs/puzzle-objective.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/play/specs/puzzle-offline-days.feature](../../../product/play/specs/puzzle-offline-days.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/puzzle-offline.feature](../../../product/play/specs/puzzle-offline.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/play/specs/puzzle-opponent.feature](../../../product/play/specs/puzzle-opponent.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/puzzle-outcome-sync.feature](../../../product/play/specs/puzzle-outcome-sync.feature)|Story-based behavioral specification|1|16|UNVERIFIED||
|[product/play/specs/puzzle-play.feature](../../../product/play/specs/puzzle-play.feature)|Story-based behavioral specification|1|14|UNVERIFIED||
|[product/play/specs/puzzle-quota.feature](../../../product/play/specs/puzzle-quota.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/play/specs/puzzle-rating.feature](../../../product/play/specs/puzzle-rating.feature)|Story-based behavioral specification|1|14|FAIL|U04 X17|
|[product/play/specs/puzzle-ready.openslo.yaml](../../../product/play/specs/puzzle-ready.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[product/play/specs/puzzle-refusals.feature](../../../product/play/specs/puzzle-refusals.feature)|Story-based behavioral specification|1|27|FAIL|X01|
|[product/play/specs/puzzle-review.feature](../../../product/play/specs/puzzle-review.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[product/play/specs/puzzle-selection.feature](../../../product/play/specs/puzzle-selection.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[product/play/specs/puzzle-skip-clock.feature](../../../product/play/specs/puzzle-skip-clock.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/play/specs/puzzle-sound.feature](../../../product/play/specs/puzzle-sound.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/play/specs/puzzle-spectator.feature](../../../product/play/specs/puzzle-spectator.feature)|Story-based behavioral specification|1|12|UNVERIFIED||
|[product/play/specs/puzzle-stats-summary.feature](../../../product/play/specs/puzzle-stats-summary.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/play/specs/puzzle-stats.feature](../../../product/play/specs/puzzle-stats.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/secret-choices.feature](../../../product/play/specs/secret-choices.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[product/play/specs/shared-victories.feature](../../../product/play/specs/shared-victories.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/play/specs/solve-flow.feature](../../../product/play/specs/solve-flow.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/play/specs/solve-move-rules.feature](../../../product/play/specs/solve-move-rules.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/play/specs/solve-show-solution.feature](../../../product/play/specs/solve-show-solution.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/play/specs/space-follows-the-host.feature](../../../product/play/specs/space-follows-the-host.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[product/play/specs/ubiquitous-language.yml](../../../product/play/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|198|FAIL|U04|
|[product/play/specs/unfinished-game-limit.dmn](../../../product/play/specs/unfinished-game-limit.dmn)|Lower-level functional specification|1|18|UNVERIFIED||
|[product/play/specs/unfinished-game-return.feature](../../../product/play/specs/unfinished-game-return.feature)|Story-based behavioral specification|1|24|FAIL|X01|
|[product/games/hearts/specs/hearts-accessibility.feature](../../../product/games/hearts/specs/hearts-accessibility.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/games/hearts/specs/hearts-away.feature](../../../product/games/hearts/specs/hearts-away.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/games/hearts/specs/hearts-breaking.feature](../../../product/games/hearts/specs/hearts-breaking.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[product/games/hearts/specs/hearts-game-sessions.feature](../../../product/games/hearts/specs/hearts-game-sessions.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/games/hearts/specs/hearts-hands.feature](../../../product/games/hearts/specs/hearts-hands.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[product/games/hearts/specs/hearts-passing.feature](../../../product/games/hearts/specs/hearts-passing.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[product/games/hearts/specs/hearts-scoring.feature](../../../product/games/hearts/specs/hearts-scoring.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/games/hearts/specs/hearts-tricks.feature](../../../product/games/hearts/specs/hearts-tricks.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[product/games/hearts/specs/ubiquitous-language.yml](../../../product/games/hearts/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|41|UNVERIFIED||
|[product/journeys/specs/journeys.yaml](../../../product/journeys/specs/journeys.yaml)|Lower-level functional specification|47|571|FAIL|M01 M02 M03|
|[product/journeys/specs/back-from-quoridor.feature](../../../product/journeys/specs/back-from-quoridor.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/journeys/specs/battleship-game.feature](../../../product/journeys/specs/battleship-game.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/journeys/specs/chess-puzzle-history.feature](../../../product/journeys/specs/chess-puzzle-history.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/journeys/specs/connect-four-game.feature](../../../product/journeys/specs/connect-four-game.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/journeys/specs/critical-journeys.feature](../../../product/journeys/specs/critical-journeys.feature)|Story-based behavioral specification|1|9|FAIL|X02|
|[product/journeys/specs/every-screen-opening.feature](../../../product/journeys/specs/every-screen-opening.feature)|Story-based behavioral specification|1|1|FAIL|X04|
|[product/journeys/specs/first-opening.feature](../../../product/journeys/specs/first-opening.feature)|Story-based behavioral specification|1|1|FAIL|X04|
|[product/journeys/specs/game-journeys.openslo.yaml](../../../product/journeys/specs/game-journeys.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[product/journeys/specs/game-session.feature](../../../product/journeys/specs/game-session.feature)|Story-based behavioral specification|1|4|FAIL|U02 X01|
|[product/journeys/specs/hearts-first-trick.feature](../../../product/journeys/specs/hearts-first-trick.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/journeys/specs/hearts-start.feature](../../../product/journeys/specs/hearts-start.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/journeys/specs/join-and-offline.feature](../../../product/journeys/specs/join-and-offline.feature)|Story-based behavioral specification|1|3|FAIL|B03|
|[product/journeys/specs/light-cycles-start.feature](../../../product/journeys/specs/light-cycles-start.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/journeys/specs/multiplayer-game.feature](../../../product/journeys/specs/multiplayer-game.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[product/journeys/specs/numberlink-packs.feature](../../../product/journeys/specs/numberlink-packs.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/journeys/specs/pong-game.feature](../../../product/journeys/specs/pong-game.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/journeys/specs/quoridor-game.feature](../../../product/journeys/specs/quoridor-game.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/journeys/specs/recover-game-session.feature](../../../product/journeys/specs/recover-game-session.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/journeys/specs/reopening.feature](../../../product/journeys/specs/reopening.feature)|Story-based behavioral specification|1|1|FAIL|X04|
|[product/journeys/specs/return-to-quoridor.feature](../../../product/journeys/specs/return-to-quoridor.feature)|Story-based behavioral specification|1|2|FAIL|X18|
|[product/journeys/specs/sokoban-packs.feature](../../../product/journeys/specs/sokoban-packs.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/journeys/specs/ubiquitous-language.yml](../../../product/journeys/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|65|FAIL|U03|
|[product/journeys/specs/using-the-tabs.openslo.yaml](../../../product/journeys/specs/using-the-tabs.openslo.yaml)|Lower-level functional specification|2|2|UNVERIFIED||
|[product/journeys/specs/word-tiles-start.feature](../../../product/journeys/specs/word-tiles-start.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/games/light-cycles/specs/light-cycles-bots-and-modes.feature](../../../product/games/light-cycles/specs/light-cycles-bots-and-modes.feature)|Story-based behavioral specification|1|19|FAIL|X01|
|[product/games/light-cycles/specs/light-cycles-connection.feature](../../../product/games/light-cycles/specs/light-cycles-connection.feature)|Story-based behavioral specification|1|16|FAIL|X01|
|[product/games/light-cycles/specs/light-cycles-crashes.feature](../../../product/games/light-cycles/specs/light-cycles-crashes.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[product/games/light-cycles/specs/light-cycles-riders.feature](../../../product/games/light-cycles/specs/light-cycles-riders.feature)|Story-based behavioral specification|1|24|FAIL|X01|
|[product/games/light-cycles/specs/light-cycles-riding.feature](../../../product/games/light-cycles/specs/light-cycles-riding.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[product/games/light-cycles/specs/light-cycles-rounds.feature](../../../product/games/light-cycles/specs/light-cycles-rounds.feature)|Story-based behavioral specification|1|6|FAIL|B05 X01|
|[product/games/light-cycles/specs/light-cycles-smooth-riding.openslo.yaml](../../../product/games/light-cycles/specs/light-cycles-smooth-riding.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q04|
|[product/games/light-cycles/specs/light-cycles-victory.feature](../../../product/games/light-cycles/specs/light-cycles-victory.feature)|Story-based behavioral specification|1|15|FAIL|X01|
|[product/games/light-cycles/specs/ubiquitous-language.yml](../../../product/games/light-cycles/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|61|UNVERIFIED||
|[platform/matchmaking/specs/availability-and-details.feature](../../../platform/matchmaking/specs/availability-and-details.feature)|Lower-level functional specification|1|10|FAIL|X01|
|[platform/matchmaking/specs/being-matched.feature](../../../platform/matchmaking/specs/being-matched.feature)|Lower-level functional specification|1|7|FAIL|X01|
|[platform/matchmaking/specs/changing-ranges.feature](../../../platform/matchmaking/specs/changing-ranges.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[platform/matchmaking/specs/competing-waits.feature](../../../platform/matchmaking/specs/competing-waits.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[platform/matchmaking/specs/complete-groups.feature](../../../platform/matchmaking/specs/complete-groups.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[platform/matchmaking/specs/lasting-outcomes.feature](../../../platform/matchmaking/specs/lasting-outcomes.feature)|Lower-level functional specification|1|6|FAIL|X01|
|[platform/matchmaking/specs/pair-restrictions.feature](../../../platform/matchmaking/specs/pair-restrictions.feature)|Lower-level functional specification|1|6|UNVERIFIED||
|[platform/matchmaking/specs/rating-ranges.feature](../../../platform/matchmaking/specs/rating-ranges.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[platform/matchmaking/specs/search-identity.feature](../../../platform/matchmaking/specs/search-identity.feature)|Lower-level functional specification|1|10|FAIL|X01|
|[platform/matchmaking/specs/ubiquitous-language.yml](../../../platform/matchmaking/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|27|UNVERIFIED||
|[platform/matchmaking/specs/waiting-for-a-match.feature](../../../platform/matchmaking/specs/waiting-for-a-match.feature)|Lower-level functional specification|1|6|FAIL|X01|
|[platform/matchmaking/specs/waits-after-time-away.feature](../../../platform/matchmaking/specs/waits-after-time-away.feature)|Lower-level functional specification|1|11|FAIL|X01|
|[product/games/numberlink/specs/complete-and-edit.feature](../../../product/games/numberlink/specs/complete-and-edit.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[product/games/numberlink/specs/draw-paths.feature](../../../product/games/numberlink/specs/draw-paths.feature)|Story-based behavioral specification|1|14|UNVERIFIED||
|[product/games/numberlink/specs/ubiquitous-language.yml](../../../product/games/numberlink/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|14|UNVERIFIED||
|[product/observatory/specs/observatory-access.dmn](../../../product/observatory/specs/observatory-access.dmn)|Lower-level functional specification|1|6|FAIL|D01|
|[product/observatory/specs/online-now.feature](../../../product/observatory/specs/online-now.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/observatory/specs/ubiquitous-language.yml](../../../product/observatory/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|22|UNVERIFIED||
|[product/observatory/specs/watching-live.feature](../../../product/observatory/specs/watching-live.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[product/games/pong/specs/pong-local-play.feature](../../../product/games/pong/specs/pong-local-play.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/games/pong/specs/pong-local-watch.feature](../../../product/games/pong/specs/pong-local-watch.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/games/pong/specs/pong-scoring.feature](../../../product/games/pong/specs/pong-scoring.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[product/games/pong/specs/pong-shared-control.feature](../../../product/games/pong/specs/pong-shared-control.feature)|Story-based behavioral specification|1|16|FAIL|X01|
|[product/games/pong/specs/pong-smooth-play.openslo.yaml](../../../product/games/pong/specs/pong-smooth-play.openslo.yaml)|Lower-level functional specification|5|6|FAIL|Q04|
|[product/games/pong/specs/ubiquitous-language.yml](../../../product/games/pong/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|26|UNVERIFIED||
|[product/developer-tools/specs/product.machine.json](../../../product/developer-tools/specs/product.machine.json)|Lower-level functional specification|1|1183|FAIL|M01 M02|
|[product/profile/specs/account-deletion.feature](../../../product/profile/specs/account-deletion.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[product/profile/specs/apple-sign-in.feature](../../../product/profile/specs/apple-sign-in.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/profile/specs/devices.feature](../../../product/profile/specs/devices.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/profile/specs/finding-a-person.feature](../../../product/profile/specs/finding-a-person.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/profile/specs/finish-signing-in.feature](../../../product/profile/specs/finish-signing-in.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/profile/specs/offline-sign-in.feature](../../../product/profile/specs/offline-sign-in.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/profile/specs/offline-username.feature](../../../product/profile/specs/offline-username.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[product/profile/specs/personal-data-export.feature](../../../product/profile/specs/personal-data-export.feature)|Story-based behavioral specification|1|13|FAIL|B05 X01 X06|
|[product/profile/specs/personal-data-retention.feature](../../../product/profile/specs/personal-data-retention.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/profile/specs/privacy-access.dmn](../../../product/profile/specs/privacy-access.dmn)|Lower-level functional specification|1|24|FAIL|D01|
|[product/profile/specs/privacy-requests.openslo.yaml](../../../product/profile/specs/privacy-requests.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01|
|[product/profile/specs/profile-audience.dmn](../../../product/profile/specs/profile-audience.dmn)|Lower-level functional specification|1|432|UNVERIFIED||
|[product/profile/specs/profile-defaults.feature](../../../product/profile/specs/profile-defaults.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/profile/specs/profile-edit.feature](../../../product/profile/specs/profile-edit.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/profile/specs/sessions.feature](../../../product/profile/specs/sessions.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/profile/specs/sign-in-abandoned.feature](../../../product/profile/specs/sign-in-abandoned.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/profile/specs/sign-in-methods.feature](../../../product/profile/specs/sign-in-methods.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/profile/specs/sign-in.feature](../../../product/profile/specs/sign-in.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/profile/specs/ubiquitous-language.yml](../../../product/profile/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|56|FAIL|U03|
|[product/profile/specs/username-rules.feature](../../../product/profile/specs/username-rules.feature)|Story-based behavioral specification|1|17|UNVERIFIED||
|[product/puzzles/specs/author-drafts.feature](../../../product/puzzles/specs/author-drafts.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/puzzles/specs/author-packs.feature](../../../product/puzzles/specs/author-packs.feature)|Story-based behavioral specification|1|8|FAIL|X15|
|[product/puzzles/specs/edit-draft-history.feature](../../../product/puzzles/specs/edit-draft-history.feature)|Story-based behavioral specification|1|16|UNVERIFIED||
|[product/puzzles/specs/edition-rules.feature](../../../product/puzzles/specs/edition-rules.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[product/puzzles/specs/keep-attempts.feature](../../../product/puzzles/specs/keep-attempts.feature)|Story-based behavioral specification|1|16|FAIL|X01 X15|
|[product/puzzles/specs/offline-work.feature](../../../product/puzzles/specs/offline-work.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[product/puzzles/specs/pack-progression.feature](../../../product/puzzles/specs/pack-progression.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[product/puzzles/specs/playtest-drafts.feature](../../../product/puzzles/specs/playtest-drafts.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/puzzles/specs/publication-recovery.feature](../../../product/puzzles/specs/publication-recovery.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/puzzles/specs/publish-packs.feature](../../../product/puzzles/specs/publish-packs.feature)|Story-based behavioral specification|1|15|UNVERIFIED||
|[product/puzzles/specs/publish-puzzles.feature](../../../product/puzzles/specs/publish-puzzles.feature)|Story-based behavioral specification|1|12|FAIL|X15|
|[product/puzzles/specs/puzzle-content-access.dmn](../../../product/puzzles/specs/puzzle-content-access.dmn)|Lower-level functional specification|1|36|UNVERIFIED||
|[product/puzzles/specs/ubiquitous-language.yml](../../../product/puzzles/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|33|UNVERIFIED||
|[product/games/quoridor/specs/learning-quoridor.feature](../../../product/games/quoridor/specs/learning-quoridor.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/games/quoridor/specs/quoridor-accessibility.feature](../../../product/games/quoridor/specs/quoridor-accessibility.feature)|Story-based behavioral specification|1|5|FAIL|X01 X14|
|[product/games/quoridor/specs/quoridor-bots.feature](../../../product/games/quoridor/specs/quoridor-bots.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/games/quoridor/specs/quoridor-health.feature](../../../product/games/quoridor/specs/quoridor-health.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/games/quoridor/specs/quoridor-modes.feature](../../../product/games/quoridor/specs/quoridor-modes.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[product/games/quoridor/specs/quoridor-movement.feature](../../../product/games/quoridor/specs/quoridor-movement.feature)|Story-based behavioral specification|1|18|FAIL|X01 X14|
|[product/games/quoridor/specs/quoridor-objectives.feature](../../../product/games/quoridor/specs/quoridor-objectives.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[product/games/quoridor/specs/quoridor-walls.feature](../../../product/games/quoridor/specs/quoridor-walls.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[product/games/quoridor/specs/ubiquitous-language.yml](../../../product/games/quoridor/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|32|UNVERIFIED||
|[platform/room/specs/match-clock.feature](../../../platform/room/specs/match-clock.feature)|Lower-level functional specification|1|14|UNVERIFIED||
|[platform/room/specs/match-recovery.feature](../../../platform/room/specs/match-recovery.feature)|Lower-level functional specification|1|5|UNVERIFIED||
|[platform/room/specs/ownership.feature](../../../platform/room/specs/ownership.feature)|Lower-level functional specification|1|7|UNVERIFIED||
|[platform/room/specs/presence.feature](../../../platform/room/specs/presence.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[platform/room/specs/tally.feature](../../../platform/room/specs/tally.feature)|Lower-level functional specification|1|8|UNVERIFIED||
|[platform/room/specs/ubiquitous-language.yml](../../../platform/room/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|27|FAIL|U03|
|[product/app-shell/specs/accessibility.feature](../../../product/app-shell/specs/accessibility.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[product/app-shell/specs/always-reachable.openslo.yaml](../../../product/app-shell/specs/always-reachable.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01 Q05|
|[product/app-shell/specs/app-addresses.feature](../../../product/app-shell/specs/app-addresses.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/app-shell/specs/app-shell.feature](../../../product/app-shell/specs/app-shell.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/app-shell/specs/app-updates.feature](../../../product/app-shell/specs/app-updates.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[product/app-shell/specs/availability.openslo.yaml](../../../product/app-shell/specs/availability.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[product/app-shell/specs/background-work.openslo.yaml](../../../product/app-shell/specs/background-work.openslo.yaml)|Lower-level functional specification|5|5|FAIL|Q01 Q05|
|[product/app-shell/specs/changes-reach-everyone.openslo.yaml](../../../product/app-shell/specs/changes-reach-everyone.openslo.yaml)|Lower-level functional specification|19|19|FAIL|Q01|
|[product/app-shell/specs/connected-services.feature](../../../product/app-shell/specs/connected-services.feature)|Story-based behavioral specification|1|1|FAIL|B01|
|[product/app-shell/specs/connection-continuity.feature](../../../product/app-shell/specs/connection-continuity.feature)|Story-based behavioral specification|1|11|FAIL|X19|
|[product/app-shell/specs/connection-restore.feature](../../../product/app-shell/specs/connection-restore.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/app-shell/specs/data-copies.feature](../../../product/app-shell/specs/data-copies.feature)|Story-based behavioral specification|1|1|FAIL|X10|
|[product/app-shell/specs/data-copies.openslo.yaml](../../../product/app-shell/specs/data-copies.openslo.yaml)|Lower-level functional specification|2|2|FAIL|Q01 Q05|
|[product/app-shell/specs/declared-environment.feature](../../../product/app-shell/specs/declared-environment.feature)|Story-based behavioral specification|1|1|FAIL|B01|
|[product/app-shell/specs/device-layouts.feature](../../../product/app-shell/specs/device-layouts.feature)|Story-based behavioral specification|1|3|FAIL|X05|
|[product/app-shell/specs/environment-release.feature](../../../product/app-shell/specs/environment-release.feature)|Non-BDD test|1|7|FAIL|X03|
|[product/app-shell/specs/healthy-devices.openslo.yaml](../../../product/app-shell/specs/healthy-devices.openslo.yaml)|Lower-level functional specification|5|5|FAIL|Q01|
|[product/app-shell/specs/heard-moments.feature](../../../product/app-shell/specs/heard-moments.feature)|Story-based behavioral specification|1|13|UNVERIFIED||
|[product/app-shell/specs/interface-sound.feature](../../../product/app-shell/specs/interface-sound.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/app-shell/specs/interrupted-preference.feature](../../../product/app-shell/specs/interrupted-preference.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/app-shell/specs/legal-documents.feature](../../../product/app-shell/specs/legal-documents.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/app-shell/specs/local-play.feature](../../../product/app-shell/specs/local-play.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/app-shell/specs/offline-open.feature](../../../product/app-shell/specs/offline-open.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/app-shell/specs/outside-services.openslo.yaml](../../../product/app-shell/specs/outside-services.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[product/app-shell/specs/privacy-retention.feature](../../../product/app-shell/specs/privacy-retention.feature)|Story-based behavioral specification|1|7|FAIL|U02 X01|
|[product/app-shell/specs/reaching-the-app.feature](../../../product/app-shell/specs/reaching-the-app.feature)|Story-based behavioral specification|1|4|FAIL|X13|
|[product/app-shell/specs/reopen-sokoban-position.feature](../../../product/app-shell/specs/reopen-sokoban-position.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/app-shell/specs/request-records.feature](../../../product/app-shell/specs/request-records.feature)|Story-based behavioral specification|1|7|FAIL|B01 X07|
|[product/app-shell/specs/request-speed.openslo.yaml](../../../product/app-shell/specs/request-speed.openslo.yaml)|Lower-level functional specification|5|5|FAIL|Q01|
|[product/app-shell/specs/request-success.openslo.yaml](../../../product/app-shell/specs/request-success.openslo.yaml)|Lower-level functional specification|2|2|FAIL|Q01|
|[product/app-shell/specs/responsive-screens.openslo.yaml](../../../product/app-shell/specs/responsive-screens.openslo.yaml)|Lower-level functional specification|9|9|FAIL|Q01|
|[product/app-shell/specs/serving-people.feature](../../../product/app-shell/specs/serving-people.feature)|Story-based behavioral specification|1|6|FAIL|B01 X08|
|[product/app-shell/specs/settings.feature](../../../product/app-shell/specs/settings.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/app-shell/specs/sound-volume.feature](../../../product/app-shell/specs/sound-volume.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/app-shell/specs/starting-the-app.openslo.yaml](../../../product/app-shell/specs/starting-the-app.openslo.yaml)|Lower-level functional specification|6|6|FAIL|Q01|
|[product/app-shell/specs/stored-files.feature](../../../product/app-shell/specs/stored-files.feature)|Story-based behavioral specification|1|2|FAIL|X10|
|[product/app-shell/specs/team-tools.openslo.yaml](../../../product/app-shell/specs/team-tools.openslo.yaml)|Lower-level functional specification|1|1|FAIL|Q01 Q05|
|[product/app-shell/specs/ubiquitous-language.yml](../../../product/app-shell/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|70|FAIL|U03|
|[product/app-shell/specs/unusable-device-data.feature](../../../product/app-shell/specs/unusable-device-data.feature)|Story-based behavioral specification|1|3|UNVERIFIED||
|[product/app-shell/specs/voluntary-offline.feature](../../../product/app-shell/specs/voluntary-offline.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/games/sokoban/specs/build-boards.feature](../../../product/games/sokoban/specs/build-boards.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/games/sokoban/specs/check-boards.feature](../../../product/games/sokoban/specs/check-boards.feature)|Story-based behavioral specification|1|13|FAIL|X01|
|[product/games/sokoban/specs/complete-puzzles.feature](../../../product/games/sokoban/specs/complete-puzzles.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/games/sokoban/specs/move-and-push.feature](../../../product/games/sokoban/specs/move-and-push.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/games/sokoban/specs/place-pieces.feature](../../../product/games/sokoban/specs/place-pieces.feature)|Story-based behavioral specification|1|10|UNVERIFIED||
|[product/games/sokoban/specs/publish-sokoban-puzzles.feature](../../../product/games/sokoban/specs/publish-sokoban-puzzles.feature)|Story-based behavioral specification|1|20|FAIL|X01|
|[product/games/sokoban/specs/starter-pack.feature](../../../product/games/sokoban/specs/starter-pack.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/games/sokoban/specs/ubiquitous-language.yml](../../../product/games/sokoban/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|42|UNVERIFIED||
|[product/games/sokoban/specs/undo-and-redo-moves.feature](../../../product/games/sokoban/specs/undo-and-redo-moves.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/games/sokoban/specs/warehouse-packs.feature](../../../product/games/sokoban/specs/warehouse-packs.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/spaces/specs/deleted-account-spaces.feature](../../../product/spaces/specs/deleted-account-spaces.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/spaces/specs/hosting-limit.dmn](../../../product/spaces/specs/hosting-limit.dmn)|Lower-level functional specification|1|12|UNVERIFIED||
|[product/spaces/specs/live-updates.feature](../../../product/spaces/specs/live-updates.feature)|Story-based behavioral specification|1|4|FAIL|B01 X09|
|[product/spaces/specs/space-add-person.feature](../../../product/spaces/specs/space-add-person.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[product/spaces/specs/space-connection-comes-and-goes.feature](../../../product/spaces/specs/space-connection-comes-and-goes.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/spaces/specs/space-device-control.feature](../../../product/spaces/specs/space-device-control.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/spaces/specs/space-disconnect-reconnect.feature](../../../product/spaces/specs/space-disconnect-reconnect.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/spaces/specs/space-friend-join.feature](../../../product/spaces/specs/space-friend-join.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[product/spaces/specs/space-guest-host.feature](../../../product/spaces/specs/space-guest-host.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/spaces/specs/space-guest-leave.feature](../../../product/spaces/specs/space-guest-leave.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/spaces/specs/space-guest-link-join.feature](../../../product/spaces/specs/space-guest-link-join.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/spaces/specs/space-host-leaves.feature](../../../product/spaces/specs/space-host-leaves.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/spaces/specs/space-host-limit.feature](../../../product/spaces/specs/space-host-limit.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[product/spaces/specs/space-idle.feature](../../../product/spaces/specs/space-idle.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/spaces/specs/space-interruption-recovery.feature](../../../product/spaces/specs/space-interruption-recovery.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[product/spaces/specs/space-invite-reach.dmn](../../../product/spaces/specs/space-invite-reach.dmn)|Lower-level functional specification|1|36|UNVERIFIED||
|[product/spaces/specs/space-leave-without-host.feature](../../../product/spaces/specs/space-leave-without-host.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/spaces/specs/space-lifecycle.feature](../../../product/spaces/specs/space-lifecycle.feature)|Story-based behavioral specification|1|8|UNVERIFIED||
|[product/spaces/specs/space-links.feature](../../../product/spaces/specs/space-links.feature)|Story-based behavioral specification|1|9|FAIL|X01|
|[product/spaces/specs/space-live-presence.feature](../../../product/spaces/specs/space-live-presence.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[product/spaces/specs/space-needs-connection.feature](../../../product/spaces/specs/space-needs-connection.feature)|Story-based behavioral specification|1|14|FAIL|X01|
|[product/spaces/specs/space-offline-devices.feature](../../../product/spaces/specs/space-offline-devices.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/spaces/specs/space-one-person-many-devices.feature](../../../product/spaces/specs/space-one-person-many-devices.feature)|Story-based behavioral specification|1|6|UNVERIFIED||
|[product/spaces/specs/space-presence-navigation.feature](../../../product/spaces/specs/space-presence-navigation.feature)|Story-based behavioral specification|1|11|UNVERIFIED||
|[product/spaces/specs/space-remove-person.feature](../../../product/spaces/specs/space-remove-person.feature)|Story-based behavioral specification|1|11|FAIL|X01|
|[product/spaces/specs/space-rename.feature](../../../product/spaces/specs/space-rename.feature)|Story-based behavioral specification|1|18|UNVERIFIED||
|[product/spaces/specs/space-roles.dmn](../../../product/spaces/specs/space-roles.dmn)|Lower-level functional specification|1|108|FAIL|D01|
|[product/spaces/specs/space-start.feature](../../../product/spaces/specs/space-start.feature)|Story-based behavioral specification|1|1|UNVERIFIED||
|[product/spaces/specs/space-stop.feature](../../../product/spaces/specs/space-stop.feature)|Story-based behavioral specification|1|2|UNVERIFIED||
|[product/spaces/specs/space-unreachable.feature](../../../product/spaces/specs/space-unreachable.feature)|Story-based behavioral specification|1|5|UNVERIFIED||
|[product/spaces/specs/spaces-and-live-updates.openslo.yaml](../../../product/spaces/specs/spaces-and-live-updates.openslo.yaml)|Lower-level functional specification|3|3|FAIL|Q01 Q05|
|[product/spaces/specs/spaces.feature](../../../product/spaces/specs/spaces.feature)|Story-based behavioral specification|1|1|FAIL|B01 X09|
|[product/spaces/specs/ubiquitous-language.yml](../../../product/spaces/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|55|FAIL|U03|
|[platform/sync-engine/specs/a-long-time-offline.feature](../../../platform/sync-engine/specs/a-long-time-offline.feature)|Lower-level functional specification|1|1|UNVERIFIED||
|[platform/sync-engine/specs/checked-notes.feature](../../../platform/sync-engine/specs/checked-notes.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[platform/sync-engine/specs/note-conflicts.feature](../../../platform/sync-engine/specs/note-conflicts.feature)|Lower-level functional specification|1|5|UNVERIFIED||
|[platform/sync-engine/specs/note-deleting.feature](../../../platform/sync-engine/specs/note-deleting.feature)|Lower-level functional specification|1|3|UNVERIFIED||
|[platform/sync-engine/specs/note-delivery.openslo.yaml](../../../platform/sync-engine/specs/note-delivery.openslo.yaml)|Lower-level functional specification|1|1|UNVERIFIED||
|[platform/sync-engine/specs/note-refused-edits.feature](../../../platform/sync-engine/specs/note-refused-edits.feature)|Lower-level functional specification|1|5|FAIL|X01|
|[platform/sync-engine/specs/note-writing.feature](../../../platform/sync-engine/specs/note-writing.feature)|Lower-level functional specification|1|8|FAIL|X01|
|[platform/sync-engine/specs/notes-across-app-updates.feature](../../../platform/sync-engine/specs/notes-across-app-updates.feature)|Lower-level functional specification|1|7|UNVERIFIED||
|[platform/sync-engine/specs/notes-across-devices.feature](../../../platform/sync-engine/specs/notes-across-devices.feature)|Lower-level functional specification|1|1|UNVERIFIED||
|[platform/sync-engine/specs/notes-after-a-crash.feature](../../../platform/sync-engine/specs/notes-after-a-crash.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[platform/sync-engine/specs/notes-arrive-quickly.feature](../../../platform/sync-engine/specs/notes-arrive-quickly.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[platform/sync-engine/specs/notes-offline.feature](../../../platform/sync-engine/specs/notes-offline.feature)|Lower-level functional specification|1|4|UNVERIFIED||
|[platform/sync-engine/specs/notes-saved-once.feature](../../../platform/sync-engine/specs/notes-saved-once.feature)|Lower-level functional specification|1|2|UNVERIFIED||
|[platform/sync-engine/specs/online-only-actions.feature](../../../platform/sync-engine/specs/online-only-actions.feature)|Lower-level functional specification|1|3|UNVERIFIED||
|[platform/sync-engine/specs/shared-space-membership.feature](../../../platform/sync-engine/specs/shared-space-membership.feature)|Lower-level functional specification|1|7|FAIL|X01|
|[platform/sync-engine/specs/ubiquitous-language.yml](../../../platform/sync-engine/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|49|FAIL|U03|
|[choose-a-game.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/choose-a-game.feature)|Story-based behavioral specification|1|4|UNVERIFIED||
|[control-panel.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/control-panel.feature)|Story-based behavioral specification|1|10|FAIL|X01|
|[daily-rhythm.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/daily-rhythm.feature)|Story-based behavioral specification|1|9|UNVERIFIED||
|[finding-opponents.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/finding-opponents.feature)|Story-based behavioral specification|1|12|FAIL|X01|
|[human-like-play.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/human-like-play.feature)|Story-based behavioral specification|1|8|FAIL|X01|
|[observatory.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/observatory.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[playing-pong.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/playing-pong.feature)|Story-based behavioral specification|1|3|FAIL|X01|
|[recognizing-synthetic-users.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/recognizing-synthetic-users.feature)|Story-based behavioral specification|1|7|UNVERIFIED||
|[synthetic-population-access.dmn](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/synthetic-population-access.dmn)|Lower-level functional specification|1|10|FAIL|D01|
|[synthetic-user-continuity.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/synthetic-user-continuity.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[synthetic-user-personas.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/synthetic-user-personas.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[synthetic-user-sign-in.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/synthetic-user-sign-in.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[synthetic-users-play-each-other.feature](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/synthetic-users-play-each-other.feature)|Story-based behavioral specification|1|6|FAIL|X01|
|[ubiquitous-language.yml](https://github.com/crvouga-organization/gamezilla/blob/e83e29f4f097f8adfc2a796757cfeb17adecd615/specs/synthetic-population/ubiquitous-language.yml)|Supporting test infrastructure|0|52|UNVERIFIED||
|[product/shared-kernel/specs/ubiquitous-language.yml](../../../product/shared-kernel/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|9|UNVERIFIED||
|[product/games/word-tiles/specs/ubiquitous-language.yml](../../../product/games/word-tiles/specs/ubiquitous-language.yml)|Supporting test infrastructure|0|34|UNVERIFIED||
|[product/games/word-tiles/specs/word-tiles-challenges.feature](../../../product/games/word-tiles/specs/word-tiles-challenges.feature)|Story-based behavioral specification|1|4|FAIL|X01|
|[product/games/word-tiles/specs/word-tiles-endings.feature](../../../product/games/word-tiles/specs/word-tiles-endings.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/games/word-tiles/specs/word-tiles-racks.feature](../../../product/games/word-tiles/specs/word-tiles-racks.feature)|Story-based behavioral specification|1|2|FAIL|X01|
|[product/games/word-tiles/specs/word-tiles-scores.feature](../../../product/games/word-tiles/specs/word-tiles-scores.feature)|Story-based behavioral specification|1|5|FAIL|X01|
|[product/games/word-tiles/specs/word-tiles-turns.feature](../../../product/games/word-tiles/specs/word-tiles-turns.feature)|Story-based behavioral specification|1|7|FAIL|X01|
|[product/games/word-tiles/specs/word-tiles-words.feature](../../../product/games/word-tiles/specs/word-tiles-words.feature)|Story-based behavioral specification|1|7|FAIL|X01|
