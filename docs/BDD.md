# Product behavior and evidence

## Context map

Start with the [shared vocabulary](../specs/ubiquitous-language.yml). The person using the app may be a guest or signed into an account. A space is a place people can share. A room is the separate synchronization contract. A matched game pairs people seeking opponents. A game session starts in a space. A puzzle attempt belongs to its solver, even when other people watch. A saved local choice, a confirmed shared change and a result seen on another device are three different observations.

The linked glossary owns the local meanings. Its `from` entries identify the vocabulary it imports. Ownership here identifies a subject area. Ask product owners to resolve questions of value and scope.

|Context|Local terms|Uses terms from|
|---|---|---|
|[Auth](../specs/auth/ubiquitous-language.yml)|outside account, provider, email address|kernel, profile|
|[Battleship](../specs/battleship/ubiquitous-language.yml)|Battleship, player, board|games, kernel, runtime, spaces|
|[Billing](../specs/billing/ubiquitous-language.yml)|cancellation feedback, payment record, Plus|profile|
|[Chess](../specs/chess/ubiquitous-language.yml)|game, chess, space view|billing, friends, games, kernel, matchmaking, profile, runtime, spaces|
|[Chessboard](../specs/chess-board/ubiquitous-language.yml)|activity, chessboard, position|chess, runtime|
|[Connect Four](../specs/connect-four/ubiquitous-language.yml)|Connect Four, disc, column|games, kernel, runtime, spaces|
|[Database indexing](../specs/db-indexes/ubiquitous-language.yml)|database operator, database, migration|Shared kernel only|
|[Developer tools](../specs/developer-tools/ubiquitous-language.yml)|spec, report part, UI quality check|friends, runtime, spaces|
|[Bug reports](../specs/feedback/ubiquitous-language.yml)|bug, bug report, the team's list of work|kernel, profile, runtime|
|[Friends](../specs/friends/ubiquitous-language.yml)|friend, friendship, stranger|kernel, profile, runtime, spaces|
|[Games](../specs/games/ubiquitous-language.yml)|game, the game's choices, game session|billing, friends, kernel, matchmaking, numberlink, profile, puzzles, runtime, sokoban, spaces, word-tiles|
|[Hearts](../specs/hearts/ubiquitous-language.yml)|Hearts, player, card|games, matchmaking, runtime, spaces|
|[Journeys](../specs/journeys/ubiquitous-language.yml)|critical journey, opening screen, card|battleship, billing, chess, connect-four, friends, games, hearts, light-cycles, numberlink, pong, profile, puzzles, quoridor, runtime, sokoban, spaces, word-tiles|
|[Light Cycles](../specs/light-cycles/ubiquitous-language.yml)|Light Cycles, Light Cycles Duel, Light Cycles Trio|games, kernel, matchmaking, profile, runtime, spaces|
|[Matchmaking](../specs/matchmaking/ubiquitous-language.yml)|matchmaking, wait for a match, request for a match|kernel|
|[Numberlink](../specs/numberlink/ubiquitous-language.yml)|Numberlink, puzzle, board|Shared kernel only|
|[Observatory](../specs/observatory/ubiquitous-language.yml)|administration site, User Observatory, online now|auth, chess, connect-four, friends, games, kernel, profile, runtime, synthetic-population|
|[Pong](../specs/pong/ubiquitous-language.yml)|Pong, court, paddle|games, kernel, matchmaking, puzzles, spaces|
|[Identity](../specs/profile/ubiquitous-language.yml)|personal data, account deletion, personal-data export|billing, runtime, spaces|
|[Puzzles](../specs/puzzles/ubiquitous-language.yml)|puzzle, author, draft|billing, chess, games, profile, runtime, spaces|
|[Quoridor](../specs/quoridor/ubiquitous-language.yml)|Quoridor, Classic Quoridor, Four-Player King of the Hill|games, puzzles, runtime, spaces|
|[Room](../specs/room/ubiquitous-language.yml)|room, everyone, present|kernel|
|[App](../specs/runtime/ubiquitous-language.yml)|recovery copy, Settings, work offline|billing, chess, developer-tools, friends, games, profile, puzzles, sokoban, spaces|
|[Sokoban](../specs/sokoban/ubiquitous-language.yml)|Sokoban, board, board size|profile, puzzles|
|[Spaces](../specs/spaces/ubiquitous-language.yml)|space, controlling device, Use this device|billing, chess, friends, games, kernel, profile, runtime|
|[Sync engine](../specs/sync-engine/ubiquitous-language.yml)|note, title, body|kernel|
|[Synthetic Population](../specs/synthetic-population/ubiquitous-language.yml)|Synthetic Population, Synthetic User, Synthetic Population panel|auth, battleship, chess, connect-four, games, kernel, observatory, pong, profile, spaces|
|[Word Tiles](../specs/word-tiles/ubiquitous-language.yml)|Word Tiles, Word Tiles for three, Word Tiles for four|games, puzzles|

## Product contract inventory

[Conformance](../specs/conformance.yaml) lists the capabilities, contracts, environments and release gates. The feature in the owning context gives examples. The decision tables describe combinations of input conditions. A passing registration check alone establishes no decision agreement. Require the observed output fields and input IDs from every applicable observer. A missing enforcement path needs an owner decision about the scope and an explicit contract before it can be exempted.

[The shared steps catalog](STEPS_CATALOG.md) describes automation. A specification should still make sense without it. For a change, identify a beneficiary or a caller and a reason. Record a concrete example and a contrasting outcome with the product, implementation and test perspectives. Write down disagreements before changing code. Keep a failing example or missing-capability observation, the subsequent result and any untested conditions. A single agent simulating three roles cannot confirm stakeholder agreement.

A deterministic simulation provides repeatable examples. A field objective requires measurements from its declared environment, population and time window. Neither a missing sample nor a host that cannot exercise a required interaction certifies the claim. Keep synthetic measurements separate from field health. Local runs may expose a missing prerequisite. Resolve it on a suitable host and retain the evidence for the requested layer.

## Model boundaries

The [chart](../specs/product.machine.json) and [routes](../specs/journeys.yaml) describe candidate paths. Each event must apply in an active region and the final states must hold. A feature fragment identifies a heading by its lower-case words joined with hyphens. The verifier checks those references. A route check establishes consistency of the chart. It does not establish product parity or turn assumptions into product requirements.

* A [completed puzzle](../specs/games/puzzle-attempt-resume.feature) may wait for a manual request. The selected delay applies to automatic advancement. Having another puzzle available and showing it are distinct.
* [Membership grace](../specs/billing/grace-ends.feature) and [refunds](../specs/billing/refunds.feature) have distinct triggers. The [billing decisions](../specs/billing/access.dmn) govern capabilities.
* [Feed settings](../specs/games/puzzle-feed.feature) distinguish preview, saved choice and effect on the next puzzle. A choice displayed locally cannot demonstrate that another device received it.
* A [declined request](../specs/friends/friend-request-decline-cancel.feature) and a blocked person have different recovery paths.
* The [game choices](../specs/games/game-choices.feature) vary by game. Check the supported mode before assuming a game has matchmaking. [Stand-ins](../specs/games/multi-seat-stand-ins.feature) depend on seats and elapsed time, separately from the connection status shown to a participant.
* Settings on the device, the testing tool and the administration site have different entry points. Entering the site still requires authorization before using the Observatory or importing puzzles.

## Decisions recorded during remediation

On 2026-12-15 the requester confirmed two requirements.

* [Puzzle ratings](../specs/games/puzzle-rating.feature) decrease equally for a wrong move and a hinted solve from equal settled ratings on an easier puzzle. The example uses 1500 for both people and 1300 for the puzzle. This example makes no claim that every puzzle has this direction of change.
* Server coverage remains required. Keep actions that lack a server operation visible in a separate [owner review](audits/bdd/SERVER_REVIEW.md). Application or device checks cannot discharge an outstanding server comparison.

## Change record for authorized contributors and agents

Use this outline before implementation and update it with the results. Respect the [contribution policy](../CONTRIBUTING.md).

|Record|What to include|
|---|---|
|Intended effect|Name the beneficiary or caller, capability, value and link to the requirement. Identify preserved behavior for maintenance.|
|Example|Give the starting conditions, event and observable result. Include a plausible counterexample or exact boundary where relevant.|
|Decision|Give the date, actual product, development and testing perspectives, disagreements and remaining questions. Ask the owner about conflicting outcomes. Record missing input as UNVERIFIED.|
|Automation|Link the exact example to the operation and an independent observation. Include seed, failure and timing cases when applicable.|
|Results|Record the earlier failure where reproducible, the result after the change, the hosts, any unsupported behavior and each unrun check. Distinguish local decisions, server enforcement, simulations and live observations.|

For new model drivers register the route and owning feature in [the route list](../libs/harness-ts/src/product-journey.ts). The specification verifier checks that the route cites its owning feature. The runner hashes both model documents in each affected partition. On completing a route, the driver records its name and the model revision on the scenario. Only a successful scenario, including cleanup, can supply this evidence. The [conformance report](../libs/tools-harness-ts/conformance/evaluate.ts) requires these observations for every declared route and every required variant of its feature. A missing product driver leaves an open question for the owner and prevents certification. The chart alone cannot establish that a product rule is intended. Verify that each proposed outcome has an independent observable effect before connecting it.

## Executing examples

Keep the feature readable in product language. Its step bindings open the [same scenario target](EXPLORATORY_AND_REGRESSION_TESTING.md#one-target-per-simulated-behavior) used for exploration and regression. Each Then asserts the outcome at that point in the example. The engine also checks applicable proven invariants during the sequence, after recovery and at disposal. An example can therefore expose a broken guarantee beyond its own Then assertions. Keep the explicit assertions so the example still explains its intended outcome.

## Product acceptance evidence

At feature completion, run `bun run walkthrough:changed --list` (use `--base=<commit>` for committed changes) and `bun run walkthrough:coverage <feature>`. Include affected peers, observers, permissions and device variants. Add or revise plans for changed behavior. Record real interactions with `bun run walkthrough:run <id> --small` or `bun run walkthrough:changed`. Keep fast tests independent. Report run IDs, verification results and gaps. Only the human reviewer can approve an execution.

Use `bun run walkthrough:setup` after installing workspace dependencies. The recorder needs Chromium, FFmpeg with drawtext, libass and libvpx, ffprobe, zip and unzip. The reviewer needs a licensed local @heroui-pro/react 1.0.1 package. Set `HEROUI_PRO_DIR` to its installed directory if it is outside the HeroUI cache. Use `bun run walkthrough:all` to record and serve or `bun run walkthrough:review` to open existing captures at [127.0.0.1:4318](http://127.0.0.1:4318/). See `bun run walkthrough:run --help` for the command reference and authoring guide.

Pass a feature file to `bun run walkthrough:run --list` to find its journeys. In Coverage, check the scope of the linked step. A verified checkpoint covers only the recorded interaction. Use the owning functional suite for the remaining rules, including server-only effects. Keep explicit gaps for cases with no observable journey.

For diagnosis, start with `bun run walkthrough:inspect <id>`, then `--step=<step>`, the contact sheet, selected screenshots and sanitized traces. Use video when needed. Review the yellow pointer and press markers in both the individual and composite recordings. Run one stack at a time on a busy machine and retain failed recordings for diagnosis.
