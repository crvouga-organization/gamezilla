# BDD findings

**FAIL** at `e83e29f4f097f8adfc2a796757cfeb17adecd615`. Each entry and its linked rows form one finding. Paths start at repository root. A gap in what a check proves does not itself establish a product defect.

## Reading the evidence

The [rubric](rubric.md#source-and-force) maps each code in the headings to the article. C and D use the lead, Overview and Principles. BRIEF uses the lead and Overview. S and A use Behavioral specifications. U uses Specification as a ubiquitous language. X uses Specialized tooling and Tooling principles. L uses Story versus specification. T uses The three amigos.

[Feature findings](evidence/feature-findings.tsv) gives **all affected expanded examples, lines, original claims and callbacks**, indexed by ID. Use [clauses](evidence/clauses.tsv) for surrounding obligations and [callbacks](evidence/steps.tsv) for actual code. Outline rows and template lines are both retained. Other occurrence indexes are linked by finding. Infrastructure findings identify the common defect separately from witnessed failures in individual specifications. Corrections are proposals. Preserve all related outcomes, negative examples, timings and observations when separating claims.

## Execution and assertions

### X01 · High · X, U · Changing the sentence can leave execution unchanged

[All 872 changed values](evidence/unread-values.tsv). 268 capture positions in 235 callbacks go unread across 653 clause occurrences in 530 expanded examples in 137 features. These include 360 context, 78 action and 215 outcome occurrences. Checked formal use, tuple holes and omitted arguments against runtime definitions. Each alternate re-matched the same callback with other values preserved. The probe tested binding, without running 872 complete altered scenarios. Setup or another check may still establish the current example. The binding cannot distinguish the two claims through the discarded argument.

* `product/spaces/specs/deleted-account-spaces.feature:25` → `product/friends/friends-harness/tests/steps/account-privacy.steps.ts:69`. “Only [person]” becomes a count of one. A different person could remain. Compare the exact singleton identity seen by the observer before the deadline.
* `product/observatory/specs/watching-live.feature:24` → `product/observatory/observatory-harness/tests/steps/watching-live.steps.ts:110` checks ongoing state, ID and position. Game type and second viewpoint fall into tuple holes. Require that game, that person's visible position, continuing state and deadline. Change the game and viewpoint independently as negative controls.
* `product/auth/specs/sign-in-link.feature:55,60` → `platform/sign-in/sign-in-harness/tests/steps/sign-in-link.steps.ts:61` checks success without the destination. Compare the acknowledgement with the requested mailbox in both cases and retain identical treatment.

If a role is fixed, use a literal phrase or reject disagreement with the established role. Otherwise require changing the actor, recipient, provider, game, amount, device or clock to change execution or produce a diagnostic.

### X02 · High · X · A host limitation can pass a runner

`platform/spec-languages/gherkin-server/src/bun-test.ts:140–147,188–203` warns, skips remaining steps and returns without recording a verdict. The Bun test resolves. The repository's own `platform/spec-languages/gherkin-server/tests/host-limit.test.ts:20–46` and `evidence.test.ts:23–40` in that folder reproduced the distinction. [Throw sites](evidence/host-limits.tsv) and [conditional cases](evidence/host-conditions.tsv) identify exposure. Runtime part 11 actually reported a host limit at `product/journeys/specs/critical-journeys.feature:16` and skipped the assertion at line 17. Bun printed a pass but emitted no scenario evidence. The local browser guard is `product/app-shell/app-shell-harness/src/journeys.steps.ts:42`. The health result is UNVERIFIED. `product/developer-tools/release-gate-harness/conformance/evaluate.ts:109–120,180–195` can reject missing records separately. Replace “warn and resolve” with an incomplete record naming all remaining clauses and require completion on a capable host.

### X03 · High · D, L, X · File inspection stands in for a release

All seven examples at `product/app-shell/specs/environment-release.feature:11–54`. `product/app-shell/app-shell-harness/tests/environment-release-policy.ts:8` inspects shell fragments and workflow settings. `product/app-shell/app-shell-server/src/environment-release.ts:14–48` converts policy booleans to fixed outcomes or throws. `product/app-shell/app-shell-harness/src/environment-release-actions.ts:21–82` exercises that derived model. Empty preconditions in `product/app-shell/app-shell-harness/tests/steps/environment-release.steps.ts:20,55,84` create no running job. A script can contain the expected text and never reach it. Classified non-BDD for the claimed operational subject.

Retain a precise configuration contract. For “a newer check replaces one still running”, start two checks of the same change in an isolated workflow harness and observe cancellation and completion independently. Exercise failed preparation with notification and access, passing and failed admission, independent releases, continuing work and preservation after stop. No real release is needed.

### X04 · High · X · Movement can pass the fast opening tests

`product/journeys/specs/first-opening.feature:12`, `reopening.feature:13` and `every-screen-opening.feature:12` in that folder. `product/app-shell/app-shell-harness/src/opening-journey.steps.ts:66–89` returns immediately for two simulated checks. For every screen it checks nonempty results and settlement. `product/app-shell/app-shell-harness/tests/steps/journey-harness-host.ts:128–160` derives settlement from a missing loading indicator. A moving layout without the indicator passes. The browser branch measures movement. Keep choice, visibility, opening-screen and timing assertions. Require movement evidence for each screen on a measuring host. Make its absence explicit elsewhere. A delayed shift must fail.

The same fast host tests for a loading screen just once after starting or restarting and before opening Settings at `journey-harness-host.ts:127–140`. A transient earlier spinner is invisible to that snapshot. At `product/journeys/specs/first-opening.feature:11` and `reopening.feature:12`, retain Settings access and the returning user's strict one-second bound. Check for the loading screen throughout the opening interval, as a separate condition from movement. A control that renders it briefly and removes it before Settings should fail.

### X05 · High · S, X · Two visible controls cannot prove reachability everywhere

`product/app-shell/specs/device-layouts.feature:9–28` → `product/app-shell/app-shell-harness/tests/steps/device-layout.steps.ts:12–63` → `product/app-shell/app-shell-harness/src/device-layout.ts:25–49`. Place is a path, preference is sound, “every control” is visibility of Sound and About. Visible controls can be unreachable. No third control is required. `product/developer-tools/specs/conformance.yaml:189–211` promises browser editions, input modes, preservation and complete capability access. `product/developer-tools/release-gate-harness/conformance/evidence-map.ts:9–28` supplies broad file references including tabs and Settings for keyboard use. It gives no browser-version-by-capability proof. See [mapped promises](evidence/requirements.tsv).

After each change of available space, verify the same place and saved values, enumerate intended actions independently and operate each through the promised mode. Cover the reverse changes where promised. Track broader capability and edition obligations separately. A covered control must be distinguishable from a usable one.

### X06 · High · D, X · Export completeness has a common source of error

`product/profile/specs/personal-data-export.feature:29–33` → `product/profile/account-privacy-harness/src/exports.steps.ts:159–170` compares keys with the registered categories obtained through `privacy-reads.ts:6`. Both lists can omit a category or contain keys with no records. Use `product/profile/specs/ubiquitous-language.yml:13–19` as an independent starting list. Expect particular retained records in their categories, readable and reusable forms within 24 hours and exclusion of another person's private data. Agree how empty categories appear.

### X07 · High · X · An empty trail can look complete

`product/app-shell/specs/request-records.feature:10,25,31` → `apps/stack/tests/steps/traces.steps.ts:47,147–184`. Acceptance by ingestion cannot demonstrate a trace of an app action. An empty list has no unknown environments. Zero answered account requests returns before the attribution check. Require a known disposable actor's action, matching record, expected environment and association. Retain population checks for unknown environments and missing names. Record missing evidence for zero qualifying activity.

### X08 · High · I, X · Hidden tolerances redefine success

`product/app-shell/specs/serving-people.feature:25–32`. `apps/stack/tests/steps/database-trips.steps.ts:14–15,26–62` tests the **best** of three database opens against 60 ms. Times 40, 400 and 800 ms pass regardless of when saved data appears. `apps/stack/tests/steps/traces.steps.ts:186–209` permits up to one failure in four over three minutes. “Finishes the work” hides that condition. Keep both diagnostics. Show the actual wait for saved data and eventual disposition of named work. Ask owners for acceptable distribution, deadlines and retries before translating helper constants into product rules.

### X09 · High · X · Spaces lack participation and delivery witnesses

`product/spaces/specs/spaces.feature:10–11` → `apps/stack/tests/steps/rooms.steps.ts:43,54` checks the same deployed binding twice. `product/spaces/specs/live-updates.feature:11,14,17` → `realtime-broker.steps.ts:53–67` checks two statuses and a configured path. All may pass without anyone joining or receiving a change. Retain readiness. Alice opens a space, Bob joins, Alice changes what the space shows and both see the activity there. Check membership, publication and reception independently. Keep the refusal cases.

### X10 · High · X · Names and recent jobs cannot prove data coverage

`product/app-shell/specs/stored-files.feature:11` → `apps/stack/tests/steps/object-store.steps.ts:9` compares one bucket name. The later round trip cannot establish separation. `product/app-shell/specs/data-copies.feature:11` → `data-copies.steps.ts:14–31` checks a successful recent database backup by start time. It lacks an inventory of “everything”. Retain both diagnostics. Verify isolated synthetic records in two disposable environments and reconcile a timestamped inventory with a restored copy. Preserve the independent recovery drill in `product/app-shell/specs/data-copies.openslo.yaml`. Confirm stores included and whether the day runs to start or completion.

### X11 · High · X · Readiness substitutes for transactions

`product/billing/specs/payments.feature:10,13` → `apps/stack/tests/steps/billing.steps.ts:18–56`. One provider configuration can validate. The mode check skips absent settings and can have zero mismatches with no settings. `product/feedback/specs/receiving-bug-reports.feature:10` → `bug-reports.steps.ts:4–10` compares serialized readiness. `product/feedback/feedback-server/src/bug-report-http-app.ts:133–152` checks both destinations without observing delivery. Preserve readiness and environment restrictions. Verify a sandbox Plus transaction reaches the intended account and a synthetic report reaches a controlled recipient. Use approved non-mutating evidence for production mode. No real charge or external report is needed.

### X12 · High · X · Configured sign-in can mask a stranded person

`product/auth/specs/sign-in.feature:10,16,20` → `apps/stack/tests/steps/client-config.steps.ts:73` checks flags, `google-oauth.steps.ts:19–26,52` treats a redirect without the known error path as acceptance and `api.steps.ts:136–155` checks status below 500 and response headers for a simulated exchange. All can hold without the web app knowing the result. Keep those contracts. Observe offered and absent choices, agreed return destination and visible state back in the initiating app for success and refusal. Keep the team-account round trip at lines 28–31.

### X13 · Medium · I, X · Duration and destination differ

`product/app-shell/specs/reaching-the-app.feature:12–19`. `apps/stack/tests/steps/api.steps.ts:102–115` rejects equality at 14 days despite “at least”. `web-app.steps.ts:8–22` accepts a root marker without a usable app and any status from 200 through 399 at the alternate address. Keep transport diagnostics. Use a fixed clock just below, at and above 14 days. Require arrival at this app and a usable starting view from each promised address.

### X14 · Medium · X · A generic rejection loses its explanation

`product/games/battleship/specs/battleship-shots.feature:57` → `product/games/battleship/battleship-harness/tests/steps/battleship-shots.steps.ts:189` accepts a generic illegal move for a repeated choice of C3. `product/games/quoridor/specs/quoridor-accessibility.feature:38` and `quoridor-movement.feature:106` → `product/games/quoridor/quoridor-harness/tests/steps/quoridor-objectives.steps.ts:130` and `quoridor-positions.steps.ts:98` accept the same participant-turn rejection for being a watcher and being out of turn. Keep refusal and unchanged state. Require the actual reason, named cell or South's turn where promised, in the person's modality. Swap explanations to prove the checks discriminate.

### X15 · High · X · Discoverable, retained and editable are different

`product/puzzles/specs/author-packs.feature:50` and `publish-puzzles.feature:75` → `product/play/game-puzzle-harness/tests/steps/author-packs.steps.ts:125` and `publish-puzzles.steps.ts:144` use title or draft presence, via `src/content-observations.ts:13–32`. `product/puzzles/specs/keep-attempts.feature:107` → `tests/steps/keep-attempts.steps.ts:199–218` in that package returns when an earlier attempt exists after checking that its title differs. The new edition may be impossible to start. Retain title and pack order, then make and persist a permitted edit. After resuming River, start Valley independently and verify River's position remains resumable. Keep the no-prior-attempt branch too.

At `product/puzzles/specs/keep-attempts.feature:76,91`, “Bob can still open his earlier attempt” maps via `product/play/game-puzzle-harness/tests/steps/keep-attempts.steps.ts:174–176` to `product/play/game-puzzle-harness/src/attempt-observations.ts:77–88`. It finds two saved IDs independently. The attempt could remain in storage while Bob has no route to it. Retain the fresh start, same edition, IDs and completion where applicable. Add “When Bob reopens his earlier River attempt, then he sees the position he left in that attempt.” Check both the restored identity and its earlier position.

### X16 · Medium · I, X · A category cannot identify current commentary

`product/games/chess/specs/puzzle-assistant-context.feature:14,22` → `product/games/chess/chess-root-harness/tests/steps/puzzle-assistant.steps.ts:99–106,129–136`. Both encouragement on retry and introduction on advance accept a nonempty message categorized as ready. `product/games/chess/chess-puzzle-harness/src/puzzle-assistant-ui.ts:27–28` reads words and an observation attribute. Wrong words tagged ready can pass. Retain exclusions of old commentary. Verify the subject and purpose of the explanation read or heard using distinguishable puzzles, without freezing incidental copy.

### X17 · Medium · I, X · Bounds allow the wrong final rating

`product/play/specs/puzzle-rating.feature:92–96,104–108` promises exactly 400 after a wrong move at the floor and exactly 3000 after a solve at the ceiling. The sentences “cannot go below 400” and “cannot go above 3000” drive inequalities at `product/game-catalog/game-plugins-harness/tests/steps/puzzle-rating.steps.ts:161–173`. A rating of 401 or 2999 respectively passes despite contradicting the title. Keep the general range rule and the inward moves at lines 86–90 and 98–102. For the two fixed points use “Then Alice's puzzle rating is 400” and “Then Alice's puzzle rating is 3000” with the existing equality check at `puzzle-outcome.steps.ts:113–118`. Confirm the new observation follows completion of the rated attempt so a stale starting value cannot pass.

### X18 · High · X · Visible controls stand in for usable actions

* `product/billing/specs/open-provider-pages.feature:12,17` → `product/billing/billing-harness/src/provider-pages.steps.ts:23,25`. The local callbacks at `product/billing/billing-harness/tests/steps/provider-pages.steps.ts:27–37` and `src/checkout-actions.ts:25–31` in that package check visibility. `apps/stack/tests/steps/release-billing-pages.ts:65–84,100–102` checks provider origin and visibility. A read-only payment input or a return control leading elsewhere could pass. Preserve the provider destination, trial and canceled checkout contexts. Use a controlled payment form to verify that Alice can enter a test method without paying. Follow the portal return and verify Alice is back in the app.
* `product/journeys/specs/return-to-quoridor.feature:16–24` → `product/app-shell/app-shell-harness/src/space-settings-journey.steps.ts:18–51`. The name actually changes to “Quoridor club”. For sharing, the helper sees a copy control. For people, it sees a close control. The two controls could be visible with all management operations disabled. Retain sharing from the same place, successful rename, original e2 move, reply, board and turn. Check that Alice gets this space's link and can perform the agreed subscription and sharing actions. Confirm which management actions matter before naming an example.

### X19 · Medium · X, I · The offline explanation can say the opposite

`product/app-shell/specs/connection-continuity.feature:86–90` → `product/app-shell/app-shell-harness/tests/steps/settings.steps.ts:133–140` reads `product/app-shell/app-shell-harness/src/app-settings.ts:201–206`. The text only needs to contain “on this device”. “Nothing works on this device” passes. Keep the separate disconnected status. Ask for specific information, for example “Alice learns which activities she can keep using offline and when her changes will sync.” The current view at `product/app-shell/app-root-client/src/connection-screen-view.tsx:123–126` names spaces, solo games and preferences, reconnection and activities that depend on connectivity. Confirm the intended list against the product rules and test its meaning, including a reversed answer. Avoid locking the scenario to one English fragment.

### X20 · High · X · Two requests can become one and two advances can look like one

`product/play/specs/puzzle-attempt-resume.feature:42–54` promises that moving on advances exactly one puzzle, even for two quick requests, and works offline. `product/play/game-session-harness/src/puzzle-screen.ts:420–430` awaits the first tap and sends the second only if the control remains visible. A run with just one request can succeed. The offline path at 395–403 also checks for replacement. Neither counts the intervening advances. `product/game-catalog/game-plugins-harness/tests/steps/puzzle-play.steps.ts:429–453` records the puzzle after the action and then checks a different ID and the solving state. `puzzle-world.ts:91–103` remembers sampled puzzles. A jump from the first to the third puzzle can satisfy both conditions.

Retain the user interaction, including a separate example for a control becoming unavailable. Exercise two attempts against the same completed puzzle under controlled scheduling. Observe one newly started attempt and no intervening attempt, with a different puzzle in progress. Preserve the offline case with the same single-advance witness. Suppressing the second attempted input or introducing an extra advancement must be distinguishable.

### X21 · High · I, X · A saved delay and an actual delayed transition are different observations

`product/play/specs/puzzle-feed.feature:62–67` says “Alice's saved feed advances after one second”. `product/game-catalog/game-plugins-harness/tests/steps/puzzle-feed.steps.ts:371–380` reopens preferences and reads a choice via `product/play/game-session-harness/src/puzzle-feed-choices.ts:74–95`. No solve or timed transition occurs there. All three variants passed. The complementary example at `product/play/specs/puzzle-attempt-resume.feature:59–63` configures one second but accepts any different puzzle within five seconds. `product/game-catalog/game-plugins-harness/tests/steps/puzzle-play.steps.ts:462–472,487–493` does not check for a premature transition. See `product/play/specs/ubiquitous-language.yml:1304–1307` for the meaning of the setting.

State the first observation precisely, for example “When Alice reopens the feed settings, the saved delay is one second.” Keep a separate example proving that the saved setting takes effect after a solve. Establish the solved puzzle's identity, observe no early advance, check the transition against the agreed clock and retain the five-second visible deadline, different puzzle and unsolved state. Agree any scheduling tolerance. A disabled automatic transition must fail the behavioral check even if the saved choice is correct.

## Decisions, generated examples and performance promises

### D01 · High · X, L · A whole decision can get credit for selected inputs

[All cases with rule locations and applied layers](evidence/decision-cases.tsv), [layer bindings](evidence/decision-layers.tsv), [capability lines](evidence/requirements.tsv). Every one of 85 rules has at least one generated hit. The supplement ran 1,187 inputs and 3,373 comparisons. 73 inputs for 14 capabilities lack a server comparison under the repository's permission coverage rule. This is a gap in demonstration, with no conclusion about actual permission enforcement.

|Decision|Capability locations in `product/developer-tools/specs/conformance.yaml`|Missing server cases|Effect|
|---|---|---:|---|
|synthetic-population-access|51–55|10|No server agreement, visible to coverage check|
|observatory-access|56–58|6|Same|
|privacy-access|59–60|24|Same|
|access|75|6|102/108 compared, seeing subscription offer omitted|
|space-roles|87–88, 121|27|81/108 compared, opponent search, matched control and running the space omitted|

`product/permissions/permissions-shared/src/server.ts:126–141` filters cases without a mapped operation. `platform/spec-languages/dmn-shared/src/compare.ts:41` respects applicability. `product/developer-tools/release-gate-harness/conformance/evaluate.ts:292–323` looks for a server agreement at decision scope. One covered capability can therefore mask four uncovered ones across the last two tables. Generate an obligation for every required capability, applicable input and observation. Keep application-only checks. Resolve genuinely client-only scope with the owner and document the boundary. A supported decision needs an independent demonstration at its actual enforcement point.

### D02 · High · X · Registration can stand in for decision comparisons

`product/developer-tools/release-gate-harness/conformance/lines.ts:71–80` and `evaluate.ts:205–232`. Supplying only a successful `bound` record to the real evaluator satisfied the decision-conformance line for each of the [18 decisions](evidence/evidence-reducer.tsv). No agreement was supplied. Other lines, including decision analysis, can still fail. Require the exact generated comparison set, including claimed output fields and counts. Remove any one required comparison in a regression test and require the line to fail.

### Q01 · Critical · X · No observations can produce a quality pass

[Each objective and binding](evidence/objectives.tsv), [383 individual empty-source results](evidence/empty-source.tsv). `product/developer-tools/specs/conformance.yaml:243–251` rules out missing evidence. With an empty in-memory metrics client across 22 live bindings, `platform/spec-languages/openslo-shared/src/evaluate.ts:70–78,126–133` correctly found no evidence for all 81 objectives. `apps/stack/tests/openslo/live-metrics.ts:68` selects quiet handling. `platform/spec-languages/openslo-server/src/bun-test.ts:175–183,223–229` then records success for **79 objectives in 21 files** and 258 alert checks. 44 validity and binding checks also passed. Both tab checks correctly failed, following `apps/stack/tests/openslo/using-the-tabs.binding.ts:9`. The controlled inputs tested how the bridge treats missing measurements. Actual service health remains UNVERIFIED.

Example — “no sign-in checks this week” should yield insufficient evidence and block the required line, even when paging is suppressed. Keep a distinct result for insufficient traffic, failed measurement, observed breach and observed success. Exercise each through the reporting boundary.

### Q02 · High · X · One objective can stand for its siblings

`product/developer-tools/release-gate-harness/conformance/evaluate.ts:205–232` accepts a nonempty set with no failed matching records. Supplying only the first objective satisfied the corresponding harness or live line in [all 28 files](evidence/evidence-reducer.tsv), including 16 with more than one objective check. Single-check files are controls. This probes an individual line only. Require every named target, budget, alert and required slice implied by the binding. For a two-target age distribution, the stricter target must remain independently required if the looser target succeeds.

### Q03 · High · X, L · Population and simulated window have different scopes

**UNVERIFIED** for population claims. All six harness files, ten SLOs and eleven targets are indexed in [objectives](evidence/objectives.tsv) and [measure sources](evidence/measures.tsv). `product/play/specs/matched-game-ready.openslo.yaml:31–44` speaks about four weeks of compatible pairs. `product/game-catalog/game-plugins-harness/tests/openslo/matched-game-ready.binding.ts:60–75` uses six pairs. Sibling bindings `game-session-delivery.binding.ts:73–90` and `puzzle-ready.binding.ts:103–118` use controlled selections and virtual timestamps. `platform/sync-engine/sync-engine-harness/tests/openslo/note-delivery.binding.ts:7–24` uses a seeded run. Pong and Light Cycles measure scripted frame histories. These are useful repeatable checks. They cannot alone establish a rolling field population. Establish whether the obligation is simulated, operational or both. Keep all seeded checks and distinguish the two populations in reports. This open question is excluded from violation totals.

### Q04 · Medium · U, X · One refresh has two incompatible translations

`product/games/light-cycles/specs/light-cycles-smooth-riding.openslo.yaml:30–42` describes less than 1/60 second but uses ≤0.016. A 0.0165-second deviation meets only the prose. `product/games/pong/specs/pong-smooth-play.openslo.yaml:110–123` says within 1/60 but uses ≤0.017. A 0.0169-second delay meets only the executable threshold. See the two [Q04 rows](evidence/objectives.tsv). Agree quantization and inclusivity, then derive the wording and measurement from one exact duration. Exercise either side and equality. Retain the separate proportions and windows.

### Q05 · High · X · Days or minutes without checks disappear

[All 20 single-event probes](evidence/checks.tsv) used one good event one minute before the end of seven days. All 20 evaluated as 100% observed. `product/infrastructure/infra-observability-server/src/slo-live.ts:86–127` groups returned samples. `platform/spec-languages/openslo-shared/src/evaluate.ts:184–210` divides only by populated slices. 18 promises explicitly restrict missing checks, including `product/auth/specs/signing-in.openslo.yaml:39–53`, daily checks, twice-weekly drills and minute budgets. The two tab targets describe checked openings and remain UNVERIFIED for required cadence. Compare expected scheduled occurrences to actual runs first, distinguishing multiple events per run. One daily success with six absent must not certify a seven-day daily promise. Never demand 168 hourly checks for a daily schedule.

## Models and living documentation

### M01 · High · D, L, X · Declared model routes have no product execution path

`product/developer-tools/specs/product.machine.json:1–20` and `product/journeys/specs/journeys.yaml:1`. [439 states](evidence/model-states.tsv), [1,183 transitions](evidence/model-transitions.tsv) and [47 journeys](evidence/model-journeys.tsv). The root allow-list `product/developer-tools/release-gate-harness/scripts/spec-kinds.ts:1–6` and decoupling checks at `spec-decoupling.ts:93–100` admit files. The execution catalog in `product/developer-tools/release-gate-harness/conformance/world.ts:42` omits them. Local reference searches and runner discovery found no adapter comparing this event stream to the product. Links to whole features do not assert transitions. The chart labels 432 states assumed and seven have no confidence field. Treat these as proposed lower-level contracts with unresolved authority.

Start with an agreed route. Replace “visit a chart state” with applying the same named event to the model and a product driver and independently observing the corresponding product effect after each step. Preserve parallel regions, refusals and end assertions. Keep exploratory states visible and identify the unvalidated ones. The audit replay reached 201 states including ancestors and traversed 254 distinct transitions. The remaining states and edges are a coverage question, without implying every edge needs its own story.

### M02 · Medium · D, U · Model citations no longer identify evidence

[All 3,277 source references](evidence/model-links.tsv). 58 point to absent files, 35 to blank lines and three beyond the file. `product/developer-tools/specs/product.machine.json:9` references the deleted context map. The route at `product/journeys/specs/journeys.yaml:855` also names that missing map. See [route references](evidence/model-journeys.tsv). Of the absent chart targets, 40 cite `docs/statecharts/SPEC_CONFLICTS.md` and 18 cite `specs/README.md`. Change “file and drifting line” to a stable rule or example ID with a checked source link. Resolve each intent before repointing it. A nonblank target alone does not prove relevance.

### M03 · High · X, L · The chart silently ignores 34 route events

Both XState and a separate hierarchy traversal agreed on all 571 steps. [Replay](evidence/model-replay.tsv) gives each journey line, ordinal, event, before and after state and matching edge lines. A missing edge differs from an intentional refusal. Record the latter explicitly with a reason and expected unchanged state.

|`product/journeys/specs/journeys.yaml`|Unhandled|Consequence and correction|
|---|---:|---|
|654|2|Sound preferences and return to Settings go unhandled. End still matches. Bind current preference actions and verify persistence at reopen.|
|693|12|Observatory control panel missing. Establish the administration-site context before opening the Observatory and retain the watching and return assertions.|
|817|8|Puzzle addition never reaches Finished. Enter from the declared site, preserve team access, file, attempted addition and failure reporting.|
|855|12|Tour ends in the requested identity and lobby despite skipped actions. Fix entry paths and assert each intermediate effect.|

Compare `product/developer-tools/specs/product.machine.json:12612–12615,13532` for the two entry paths. Require explicit applicability before advancing. A successful terminal match cannot erase a rejected earlier event.

## Language, examples and direction

The following are substantive readability and example findings under the requested strict standard. The article's recommended story form permits different syntax. The [occurrence table](evidence/feature-findings.tsv) includes each flagged use. [Scenario rows](evidence/scenarios.tsv) preserve five separate BRIEF judgments. UNVERIFIED means the audit did not establish the lens fully. It is never a hidden pass.

### B01 · Medium · R, I, S · Operational examples restate the promise

22 occurrences spanning serving people, request records, spaces, live updates, sign-in, billing, connected services and the declared environment. `product/app-shell/specs/serving-people.feature:10–20` repeats “everything ... ready” with no distinguishing observation. `product/app-shell/specs/request-records.feature:18–19` hides a five-minute threshold at `apps/stack/tests/steps/traces.steps.ts:116–145`. A reader cannot predict the result for a delayed record. Replace “up to date” with an identified action at a known time, when it can be found and what the team sees, plus a stale counterexample. Confirm the threshold first. Use named service obligations and witnesses for each of the other rows. A standing condition may have an implicit event.

### B02 · Medium · R, I, E, A, L · Fixture labels carry the rule

39 examples across database index maintenance. `platform/db/specs/planning.feature:8–32` names thresholds but hides the actual adjacent inputs. `platform/db/db-indexes-harness/src/index-planning-fixtures.ts:8–24` supplies 9,999, 10,000 and 10,001 rows and factors 2.99, 3 and 3.01. `platform/db/specs/persisted-interruption.feature:10,25` hides the composition of “mixed reconciliation”. The fixture wrapper adds test vocabulary while the relevant facts remain elsewhere.

Use “Given an online candidate with 9,999 rows and a minimum of 10,000, when the reconciler plans, then it proposes zero indexes and attempts no writes”. Preserve both neighboring counts, the three improvement cases, eligibility conditions, caps, before/after each write, protection and convergence. Describe retirement by age and observed usage. Share the concrete starting catalog once. Keep this a technical specification.

### B03 · Medium · I, F, S · The offline promise and event disagree

`product/journeys/specs/join-and-offline.feature:2–25` combines open and stopped link joining with reopening. The narrative promises local reopening while disconnected. The last rule says after playing, but the example opens, disconnects, reconnects and reopens without playing. Separate the join outcomes. Keep the existing online return example under “After a device goes offline, reconnecting allows reopening onto the tabs”. Link or reuse `product/app-shell/specs/offline-open.feature:16,23` for actual offline reopening and demonstrate retained play where claimed. The other feature covers offline reopening. This narrative still promises it in the wrong place.

### B04 · Medium · D, I, S · File provenance lacks an independent rationale

`product/games/chess/specs/lichess-file.feature:2–4,11,17` justifies accepting only a Lichess file by restating that every puzzle comes from one. Beneficiary, acceptance and rejection are identifiable. Why that provenance matters independently is UNVERIFIED. Keep valid selection, saving, next action, explanation on rejection, retry and no import. Provisional form — “The team can add chess puzzles only from a Lichess file. If another file is chosen, the team can correct it before any puzzle is added.” Obtain the reason for source exclusivity instead of inventing one.

### B05 · Medium · D, R, S · Time limits lack distinguishing examples

`product/auth/specs/sign-in-link.feature:29–45` checks nine and eleven minutes and reuse. Both inclusive and exclusive ten-minute implementations satisfy those examples. Add the exact ten-minute case to the existing clock-driven examples. The rule says the link lapses then. Verify refusal, explanation and signed-out state at that instant, retaining both neighboring examples and reuse. Confirm precision if the product rounds. No general rule requires arbitrary boundary cases unrelated to a stated cutoff.

The missing observations below are confirmed gaps in the readable examples. They do not establish what happened in production. Each listed line in the [affected examples](evidence/feature-findings.tsv) is retained because nearby evidence is valuable. No recommendation deletes the earlier or later cases. Open questions about inclusivity, clocks and precision remain UNVERIFIED.

|Rule and existing examples|Distinguishing example to add|
|---|---|
|`product/auth/specs/matching-accounts.feature:45–62` has confirmation at 9 and 11 minutes and separation at 11.|At minute ten try confirmation and, independently, keeping accounts separate. Check the lapse explanation, identity and signed-out state. Retain accepted separation before expiry.|
|`product/profile/specs/personal-data-export.feature:6–19` has recent and older-than-ten proof. `product/profile/specs/privacy-access.dmn:4,30` accepts proof less than ten minutes old as an input. `product/profile/specs/account-deletion.feature:36–40` already covers the instant for deletion.|Ask for export at exactly ten minutes. Require another sign-in, the explanation for export and deletion and no export prepared. A decision over a precomputed Boolean cannot catch a miscalculated proof age.|
|`product/billing/specs/grace-ends.feature:8–36` and `product/billing/specs/unreachable-payment-provider.feature:8–22` bracket seven days with six and eight. The seven-day **trial** at `product/billing/specs/free-trial.feature:18` is a separate clock. See `product/billing/specs/ubiquitous-language.yml:200–208`.|Hold cancellation, device disconnection and failed provider confirmation separate. Check access immediately before, at and just after each agreed seven-day deadline. Confirm the clock origin and inclusivity. Preserve subscription retention, subscription restrictions, recovery and the no-grace refund case. The existing day step at `product/billing/billing-harness/tests/steps/time.steps.ts:13` advances virtual time in whole days.|
|`product/feedback/specs/debug-info.feature:35–48` includes an event aged four minutes and excludes one aged six.|Place a Settings event exactly five minutes before the report snapshot. Agree whether the event is in the window. Observe the team's received report under the same consent and capture conditions.|
|`product/games/light-cycles/specs/light-cycles-rounds.feature:46–55` checks the next round at two seconds. `light-cycles-riding.feature:58–61` checks steering during a result.|Observe the winner throughout the two seconds, including just before the transition. Preserve the clear arena, starting cells, score and countdown at the deadline. An early dismissal that still leaves the second countdown on screen at two seconds must be detectable.|

### U01 · Medium · B, I, U · Companion has no defined relationship to Puzzle Assistant

`product/games/chess/specs/puzzle-assistant-accessibility.feature:46` changes from Puzzle Assistant to companion within the same feature. `product/games/chess/specs/ubiquitous-language.yml:1051–1056` publishes assistant and commentary. `product/play/specs/game-session-offline.feature:14` also uses companion without defining which behavior remains available. Replace the puzzle title with “The Puzzle Assistant waits for a solve before speaking”. Define the broader Companion and link the chess role if confirmed. Keep board, turn prompts, speech, muting and offline usability distinct.

### U02 · Low · U · Agreement and step style drift

`product/games/chess/specs/multiplayer-clock.feature:11` “1 seconds pass” → “one second passes”. `product/app-shell/specs/privacy-retention.feature:41,46` “1 days ago” → “one day ago”. `product/journeys/specs/game-session.feature:38` “The game session is startable” → “the host can start the game session”. Preserve exact clock advances, both trail owners, acceptance and readiness. Use readable singular forms in the binding too.

### U03 · Medium · U, D · The shared orientation guide is missing

[Eleven pointers](evidence/documentation.tsv) in ten vocabularies and `product/developer-tools/specs/conformance.yaml:3` refer to the context map or adjacent rulebook. Neither named guide is present at the referenced location. Local history includes removal in `a96d6fc17f`. Replace “see the context map” with a maintained index showing owners, imports, independent terms, product usage and how gates relate to promises. Generate the link list from the glossary and verify prose anchors. Keep model citations in M02 separately.

### U04 · Medium · U, I · Half credit has incompatible directions

`product/play/specs/ubiquitous-language.yml:1245–1246,1338–1344,1378–1381` and `product/games/chess/specs/ubiquitous-language.yml:336–349,456–462` promise an increase after a solve and a decrease after a wrong move. They also give a hinted solve and a wrong move the same rating change. The same starting facts cannot produce equal changes with opposite signs. Even a clean solve at the ceiling and a wrong move at the floor contradict the unqualified directions. See `product/play/specs/puzzle-rating.feature:92–96,104–108,110–124`. The “known puzzle” at `product/play/specs/ubiquitous-language.yml:923–935` gives a line of play without a numeric difficulty in the scenario.

Replace the unconditional direction with separate statements for clean, partial and zero credit, including both limits. For instance, “With equal starting ratings and the same puzzle, Bob's solve after a hint changes his rating by the same amount as Alice's wrong move. Both finish below 1500 in this example.” Specify the starting status and agreed puzzle difficulty that justify the direction. Preserve the strict decrease, parity and the comparison with a clean solve at 126–131 until reviewed. The scoring code at `product/play/game-puzzle-shared/src/derive.ts:55–72` awards both partial results 0.5. That code cannot decide the intended direction. The failing observation below needs separate diagnosis.

## Coverage across rules

The [rule matrix](evidence/rule-coverage.tsv) records every set of starting facts, triggers and results by count. The [case comparisons](evidence/contrasts.tsv) compare each expansion with every sibling in its rule. 2,881 examples have at least one sibling with changed inputs and outcomes. 129 have siblings but no such pair. 220 are the only example for their rule, of which 195 have an explicit “No counter-example” rationale. Differences in text can reflect different names, with no new outcome class. Repeated inputs can deliberately separate effects. For example, `product/billing/specs/refunds.feature:14–20` separates subscription ending from loss of access, and `product/play/specs/matched-game-result-notices.feature:73–80` separates Alice's view from Bob's. Neither the number of examples nor a stated rationale proves adequacy.

Adjacent evidence matters. `product/play/specs/matched-game-daily.feature:5–35` puts one and seven days in the choice examples, three days in successful and mismatched pairing, and eight in refusal. `product/feedback/specs/reporting-a-bug.feature:21–39` covers 3,999, 4,000 and another character after the limit. `product/play/specs/puzzle-selection.feature:7–28` admits the joint minimum and separately violates each cutoff. `product/auth/specs/sign-in-ends.feature:8–19` distinguishes 29 days from the 30-day lapse. These are positive examples of selection. They do not prove a whole feature compliant.

## Checks against overstatement

* [Six identical expanded pairs](evidence/duplicates.tsv) include authentication versus profile, offline search, private setup, matched turns, availability and device presence. They share clauses, sometimes across different systems or reasons. Confirm the distinct trigger, audience or execution boundary before removing any occurrence. [39 groups of identical check bodies](evidence/repeated-checks.tsv) include legitimate aliases, caller-dependent observers and the defects above. North and West can occupy the same technical side in different game configurations. Equal code alone does not establish a contradiction.
* Three outcome occurrences bind to action or setup helpers at `product/journeys/specs/back-from-quoridor.feature:12` and `product/spaces/specs/space-one-person-many-devices.feature:12,40`. Matching is textual. Verify the actual observation. For the former retain declining resignation, playing e2, seeing the reply, a second confirmation and returning to bot setup. A multistep example can prove a single continuing choice.
* Beyond X03, `product/games/sokoban/sokoban-harness/tests/steps/starter.steps.ts:26` accepts Bob as guest without action in two features. `product/app-shell/app-shell-harness/tests/steps/privacy-retention.steps.ts:75` accepts an absent trail without checking it, then follows Alice. Default worlds may establish these initial states. Check the supplied identity and assert or create that default explicitly. X01 covers the discarded actor. Empty setup alone is UNVERIFIED.
* Seven outcome callbacks without a direct recognized check led to provider page checks, startability, waiting and refusal observations, and two temporal monitors. See `product/billing/billing-harness/src/provider-pages.steps.ts:23–25`, `product/app-shell/app-shell-harness/src/game-session-journey.steps.ts:130`, `sokoban-journey.steps.ts:135`, `sokoban-recovery.steps.ts:101` and `platform/sync-engine/sync-engine-harness/tests/steps/{checked-notes.steps.ts:66,notes.steps.ts:184}`. Absence of a literal assertion name is insufficient evidence of a no-op.
* [Nine near-wording warnings](evidence/step-warning.tsv) include “undo but no redo” versus its opposite and “still” after a state transition. None produced ambiguous runtime matching. A keyboard action, orientation, spoken control, selected cell or distinct board presentation can be the behavior itself. No blanket rule against those details was applied.

## Collaboration and outside-in evidence · C, D, T · UNVERIFIED

[Path history](evidence/provenance.tsv) records earliest and latest visible touches of every current path. Local history yielded 748 entries touching the directory, 462 distinct commits touching current names and 348 of those with specification-style subjects. These indicators cannot establish chronology, independent review or continuity through renames. `3b1e712f25` attributes Sokoban decisions including “worker” to an owner brief. `acb057c9d2` records owner confirmation of chess rating terms. These are positive evidence of business input. Local merged change descriptions `28a27c8336` and `46a58227d9` describe a Companion rename and later repair of chess speech examples after behavior changed. They show development and testing activity, including regression repair. They cannot establish that each acceptance example preceded implementation.

`CONTRIBUTING.md:6–32` explains contribution authority and CI. No checked-in issue or pull request template established an example-discovery conversation. The available agent instructions address quota, and local agent configuration does not supply a record of business, development and testing decisions. `product/developer-tools/release-gate-harness/scripts/verify-spec-ownership.ts:10–57` and `.github/workflows/factory-scope.yml` enforce aspects of change separation. The current comparison had zero commits, so its success adds no process evidence. No remote review threads, private conversations, meeting records or production evidence were inferred from commit messages. AI can write all three perspectives from one mistaken premise. Ask an owner for the disputed intent and have someone independently challenge it with a counterexample before coding. A meeting title or a second model response cannot establish agreement.

## Advanced testing and hidden behavior

**UNVERIFIED** for complete behavioral correspondence. These techniques add substantial evidence. The [technique index](evidence/techniques.tsv) identifies direct callback calls with example locations, including 390 eventual-observation, 47 virtual-time, 38 fault or recovery and six temporal-absence entries. Those counts describe the direct-call search. Wrapped calls and automatic monitors are additional. The [helper graph](evidence/helpers.tsv) records declaration sites. Code-only suites outside the tree are dependencies when reached and are not additional source scenarios.

|Technique and evidence|What is established|Remaining question or improvement|
|---|---|---|
|Properties and deterministic runs, `platform/testing/test-runtime-shared/src/run.ts:55–75,239–258` and `checkpoint.ts:41–92`|Applied actions and virtual advances create checkpoints. Monitors have setup, state, an action observation and a final check. Failures carry property and checkpoint. Reads and explicit assertions have different paths.|A monitor need not observe every intermediate UI state. Report actual check count, triggering actor, first differing observation, seed and replay prefix. No direct call to randomActions was found in the 4,107 callback bodies. Generator availability does not mean an arbitrary input campaign ran.|
|Global checks, `product/developer-tools/test-world-harness/src/define-product-system.ts:48–64,110–133,193–196`|Registered product worlds check for error-boundary messages and global menu visibility. The menu check limits itself to the active actor on applicable hosts. Empty actor sets yield no witness.|Expose which actors and surfaces were actually eligible. Preserve the invariant and distinguish support diagnostics from a universal product claim.|
|Search and chess, `product/app-shell/app-shell-harness/src/app-composition.ts:50`, `product/search/search-harness/src/search-properties.ts:6`, `product/games/chess/chess-puzzle-harness/src/chess-properties.ts:26`|A visible search loader must clear within ten seconds. The next-puzzle monitor compares the prior ID on the move-on action and can return when no puzzle is displayed. `product/play/specs/puzzle-play.feature:11–16` supplies an explicit different-puzzle example.|A vanished puzzle is not evidence of a different puzzle. Keep a positive next-display assertion and confirm whether the search timeout is only a harness limit.|
|Temporal absence, `platform/sync-engine/sync-engine-harness/tests/steps/notes.steps.ts:223–245`, `platform/room/room-harness/tests/steps/tally.steps.ts:91`, `product/games/pong/pong-harness/tests/steps/pong-scoring.steps.ts:108`|The note monitor requires setup, changes and final bodies as well as no regression. Tally stability and a stopped ball are observed over bounded intervals, the latter for 500 ms.|Label the interval and sampling points. Add a transient wrong state to test detection before treating a finite check as evidence about an unbounded “never”.|
|Generated decision examples, `platform/spec-languages/dmn-shared/src/cases.ts:13–40` and `platform/spec-languages/dmn-server/src/bun-test.ts:180–223`|Discrete products and numeric bounds, eligible zero and one, threshold neighbors and floor/ceiling feed the declared decision. Layer checks compare applicable outputs and reject an empty comparison.|Coverage of generated partitions cannot establish facts beyond the declared domain. Require independent layer and capability membership, particularly D01 and D02.|
|Game variants, `product/game-catalog/game-plugins-harness/tests/conformance-world.ts:29–78` and `src/game-conformance.ts:121–162`|A capability and trait table selects eligible games. Fast mode adds counting race, solo count and secret pick. The same selection function supplies required games. There are 115 Games features, 1,087 expanded cases and 4,923 fast runs.|A change to a registered trait can change both the expected set and the exercised set. Diff that matrix against independently agreed game offerings. Keep useful reference games and the separate code conformance suites.|
|Fault injection, `platform/db/specs/persisted-interruption.feature:9–36` and `platform/db/db-indexes-harness/tests/steps/indexing.steps.ts:42,69,203`|Ten cases surround five write positions. A fresh run is expected to converge with protected indexes intact. `product/billing/billing-harness/src/account-privacy.ts:36` introduces an isolated provider partition.|Show which write actually committed before failure and which recovery observation can distinguish replay from lost work. Preserve before and after cases, fault isolation, stable inputs and protected-index checks.|
|Scenario sequencing, `product/friends/friends-harness/src/space-idle.steps.ts:165–194` and `product/app-shell/app-shell-harness/src/return-to-quoridor-journey.steps.ts:23–41`|The two device outcomes have a preceding memo-setting action or setup. With that memo the helper observes visibility. The Quoridor action actually plays e2 and checks the bot reply at ply two.|Separate setup from observation so a lost memo cannot make a future Then place the device itself. Keep the move, reply, resignation decision and same-space return.|
|Time-based measurements and model routes|The [measures](evidence/measures.tsv) retain each indicator and measurement path. [Replay](evidence/model-replay.tsv) separates rejected events from matching destinations.|Use Q01–Q05 and M01–M03 before making claims about operational time or product-model agreement.|

No Quint or Alloy source was found in the 499 files. This neither excludes the JSON machine nor establishes absence of models or property testing in external implementation code.

## Observations from the fast baseline

The [exception list](evidence/exceptions.tsv) joins runner failures to the actual step, definition, later clauses and execution detail. It also identifies explicit host omissions and isolated timeouts. Later clauses on a failed path have no evidence from that invocation. The [complete expected set](evidence/variants.tsv) accounts for all 7,023 instances. Each of the 23 without a passing observation appears once in that exception list, including the keyboard failure reproduced in two runs.

**FAIL** for the local keyboard execution, **UNVERIFIED** for cause. `product/app-shell/specs/accessibility.feature:55–59` failed on two independent invocations at line 57. `product/app-shell/app-shell-harness/tests/steps/accessibility.steps.ts:103–104` applies `comeBackFromSettings`. The keyboard path at `product/app-shell/app-shell-harness/tests/keyboard-actions.ts:96–107` tries to reach Back. `product/developer-tools/test-world-harness/src/actor-page.ts:85–97` traverses the simulated focus order and throws when the requested target cannot be reached. The two outcomes concerning Spaces and restored focus did not run. See [recorded observations](evidence/observations.tsv). This is useful failure attribution. Diagnose focus order, target identity and actual view with a capable host before assigning cause. Preserve both requirements and avoid replacing the keyboard journey with a pointer action. This execution failure alone adds no BDD violation.

`product/journeys/specs/pong-game.feature:9–15` reached no recorded outcome during the interrupted run. `product/app-shell/app-shell-harness/src/pong-journey.ts:48–81` uses a virtual rally bound distinct from the wall timeout. The [ledger](LEDGER.md) retains the interruption. The same lack of a verdict persisted in isolated attempts for that rematch, `specs/synthetic-population/playing-pong.feature:8,24`, `specs/synthetic-population/synthetic-user-continuity.feature:49` and `specs/synthetic-population/synthetic-users-play-each-other.feature:30`. Each exceeded a 330-second wall limit. Keep all five UNVERIFIED. Trace progress through rallies, simulated time and completion before attempting to change timeouts.

The [fast observations](evidence/observations.tsv) also show these FAIL results. Underlying causes are UNVERIFIED. Separate a product discrepancy from a faulty setup, driver or requirement before changing any expectations.

* `product/play/specs/game-sound.feature:49–53` failed for Battleship, Chess, Connect Four, Quoridor, Secret Pick and Word Tiles. The resignation cue expected by `product/game-catalog/game-plugins-harness/tests/steps/game-sound.steps.ts:52,105` never satisfied the predicate in 5 seconds of virtual time. The final lists included rating loss. Check the resigning person's result and cue independently of the rating sound.
* `product/play/specs/unfinished-game-return.feature:134–138` failed for the same six games. After confirmation, the friend setup screen check at `product/game-catalog/game-plugins-harness/tests/steps/game-choices.steps.ts:94` was still false after 300 polls over 15 virtual seconds. Preserve the destination and deadline. Trace the original setup, confirmation, result and resulting view.
* `product/play/specs/puzzle-rating.feature:117–124` failed for Chess. `product/game-catalog/game-plugins-harness/tests/steps/puzzle-outcome.steps.ts:120–125` read 1530 when expecting a value below 1500. The comparison with Bob did not run. Reconcile U04 and check both starting ratings, puzzle difficulty and actual changes before changing the example.
* `product/play/specs/puzzle-attempt-resume.feature:59–63` failed for Chess, Counting Race and Solo Count at line 62. `product/game-catalog/game-plugins-harness/tests/steps/puzzle-play.steps.ts:462` polled 100 times over five virtual seconds without observing a different puzzle. Line 63 never ran. Inspect the setting, tracked ID, solution and scheduled transition independently. The passing saved-choice examples cannot resolve this discrepancy.
