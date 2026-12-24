# Product behavior and evidence

## Context map

Start with the [shared vocabulary](../product/shared-kernel/specs/ubiquitous-language.yml). The person using the app may be a guest or signed into an account. A space is a place people can share. A room is the separate synchronization contract. A matched game pairs people seeking opponents. A game session starts in a space. A puzzle attempt belongs to its solver, even when other people watch. A saved local choice, a confirmed shared change and a result seen on another device are three different observations.

The linked glossary owns the local meanings. Its `from` entries identify the vocabulary it imports. Ownership here identifies a subject area. Ask product owners to resolve questions of value and scope.

|Context|Local terms|Uses terms from|
|---|---|---|
|[Auth](../product/auth/specs/ubiquitous-language.yml)|outside account, provider, email address|kernel, profile|
|[Battleship](../product/games/battleship/specs/ubiquitous-language.yml)|Battleship, player, board|games, kernel, runtime, spaces|
|[Billing](../product/billing/specs/ubiquitous-language.yml)|cancellation feedback, payment record, Plus|profile|
|[Chess](../product/games/chess/specs/ubiquitous-language.yml)|game, chess, space view|billing, friends, games, kernel, matchmaking, profile, runtime, spaces|
|[Chessboard](../product/chess-board/specs/ubiquitous-language.yml)|activity, chessboard, position|chess, runtime|
|[Connect Four](../product/games/connect-four/specs/ubiquitous-language.yml)|Connect Four, disc, column|games, kernel, runtime, spaces|
|[Database indexing](../platform/db/specs/ubiquitous-language.yml)|database operator, database, migration|Shared kernel only|
|[Developer tools](../product/developer-tools/specs/ubiquitous-language.yml)|spec, report part, UI quality check|friends, runtime, spaces|
|[Bug reports](../product/feedback/specs/ubiquitous-language.yml)|bug, bug report, the team's list of work|kernel, profile, runtime|
|[Friends](../product/friends/specs/ubiquitous-language.yml)|friend, friendship, stranger|kernel, profile, runtime, spaces|
|[Games](../product/play/specs/ubiquitous-language.yml)|game, the game's choices, game session|billing, friends, kernel, matchmaking, numberlink, profile, puzzles, runtime, sokoban, spaces, word-tiles|
|[Hearts](../product/games/hearts/specs/ubiquitous-language.yml)|Hearts, player, card|games, matchmaking, runtime, spaces|
|[Journeys](../product/journeys/specs/ubiquitous-language.yml)|critical journey, opening screen, card|battleship, billing, chess, connect-four, friends, games, hearts, light-cycles, numberlink, pong, profile, puzzles, quoridor, runtime, sokoban, spaces, word-tiles|
|[Light Cycles](../product/games/light-cycles/specs/ubiquitous-language.yml)|Light Cycles, Light Cycles Duel, Light Cycles Trio|games, kernel, matchmaking, profile, runtime, spaces|
|[Matchmaking](../platform/matchmaking/specs/ubiquitous-language.yml)|matchmaking, wait for a match, request for a match|kernel|
|[Numberlink](../product/games/numberlink/specs/ubiquitous-language.yml)|Numberlink, puzzle, board|Shared kernel only|
|[Observatory](../product/observatory/specs/ubiquitous-language.yml)|administration site, User Observatory, online now|auth, chess, connect-four, friends, games, kernel, profile, runtime, synthetic-population|
|[Pong](../product/games/pong/specs/ubiquitous-language.yml)|Pong, court, paddle|games, kernel, matchmaking, puzzles, spaces|
|[Identity](../product/profile/specs/ubiquitous-language.yml)|personal data, account deletion, personal-data export|billing, runtime, spaces|
|[Puzzles](../product/puzzles/specs/ubiquitous-language.yml)|puzzle, author, draft|billing, chess, games, profile, runtime, spaces|
|[Quoridor](../product/games/quoridor/specs/ubiquitous-language.yml)|Quoridor, Classic Quoridor, Four-Player King of the Hill|games, puzzles, runtime, spaces|
|[Room](../platform/room/specs/ubiquitous-language.yml)|room, everyone, present|kernel|
|[App](../product/app-shell/specs/ubiquitous-language.yml)|recovery copy, Settings, work offline|billing, chess, connect-four, developer-tools, friends, games, profile, puzzles, sokoban, spaces|
|[Sokoban](../product/games/sokoban/specs/ubiquitous-language.yml)|Sokoban, board, board size|profile, puzzles|
|[Spaces](../product/spaces/specs/ubiquitous-language.yml)|space, controlling device, Use this device|billing, chess, friends, games, kernel, profile, runtime|
|[Sync engine](../platform/sync-engine/specs/ubiquitous-language.yml)|note, title, body|kernel|
|[Synthetic Population](../product/synthetic-population/specs/ubiquitous-language.yml)|Synthetic Population, Synthetic User, Synthetic Population panel|auth, battleship, chess, connect-four, games, kernel, observatory, pong, profile, spaces|
|[Word Tiles](../product/games/word-tiles/specs/ubiquitous-language.yml)|Word Tiles, Word Tiles for three, Word Tiles for four|games, puzzles|

## Product contract inventory

[Conformance](../product/developer-tools/specs/conformance.yaml) lists the capabilities, contracts, environments and release gates. The feature in the owning context gives examples. The decision tables describe combinations of input conditions. A passing registration check alone establishes no decision agreement. Require the observed output fields and input IDs from every applicable observer. A missing enforcement path needs an owner decision about the scope and an explicit contract before it can be exempted.

[The shared steps catalog](STEPS_CATALOG.md) describes automation. A specification should still make sense without it. For a change, identify a beneficiary or a caller and a reason. Record a concrete example and a contrasting outcome with the product, implementation and test perspectives. Write down disagreements before changing code. Keep a failing example or missing-capability observation, the subsequent result and any untested conditions. A single agent simulating three roles cannot confirm stakeholder agreement.

A deterministic simulation provides repeatable examples. A field objective requires measurements from its declared environment, population and time window. Neither a missing sample nor a host that cannot exercise a required interaction certifies the claim. Keep synthetic measurements separate from field health. Local runs may expose a missing prerequisite. Resolve it on a suitable host and retain the evidence for the requested layer.

## Model boundaries

The [chart](../product/developer-tools/specs/product.machine.json) and [routes](../product/journeys/specs/journeys.yaml) describe candidate paths. Each event must apply in an active region and the final states must hold. A feature fragment identifies a heading by its lower-case words joined with hyphens. The verifier checks those references. A route check establishes consistency of the chart. It does not establish product parity or turn assumptions into product requirements.

* A [completed puzzle](../product/play/specs/puzzle-attempt-resume.feature) may wait for a manual request. The selected delay applies to automatic advancement. Having another puzzle available and showing it are distinct.
* [Membership grace](../product/billing/specs/grace-ends.feature) and [refunds](../product/billing/specs/refunds.feature) have distinct triggers. The [billing decisions](../product/billing/specs/access.dmn) govern capabilities.
* [Feed settings](../product/play/specs/puzzle-feed.feature) distinguish preview, saved choice and effect on the next puzzle. A choice displayed locally cannot demonstrate that another device received it.
* A [declined request](../product/friends/specs/friend-request-decline-cancel.feature) and a blocked person have different recovery paths.
* The [game choices](../product/play/specs/game-choices.feature) vary by game. Check the supported mode before assuming a game has matchmaking. [Stand-ins](../product/play/specs/multi-seat-stand-ins.feature) depend on seats and elapsed time, separately from the connection status shown to a participant.
* Settings on the device, the testing tool and the administration site have different entry points. Entering the site still requires authorization before using the Observatory or importing puzzles.

## Decisions recorded during remediation

On 2026-12-15 the requester confirmed two requirements.

* [Puzzle ratings](../product/play/specs/puzzle-rating.feature) decrease equally for a wrong move and a hinted solve from equal settled ratings on an easier puzzle. The example uses 1500 for both people and 1300 for the puzzle. This example makes no claim that every puzzle has this direction of change.
* Server coverage remains required. Keep actions that lack a server operation visible in a separate [owner review](audits/bdd/SERVER_REVIEW.md). Application or device checks cannot discharge an outstanding server comparison.

On 2026-12-22 the rule reached harder puzzles: a wrong move and a hinted solve count equally and neither raises the rating. Only a clean solve does. Stored ratings stay.

## Change record for authorized contributors and agents

Use this outline before implementation and update it with the results. Respect the [contribution policy](../CONTRIBUTING.md).

|Record|What to include|
|---|---|
|Intended effect|Name the beneficiary or caller, capability, value and link to the requirement. Identify preserved behavior for maintenance.|
|Example|Give the starting conditions, event and observable result. Include a plausible counterexample or exact boundary where relevant.|
|Decision|Give the date, actual product, development and testing perspectives, disagreements and remaining questions. Ask the owner about conflicting outcomes. Record missing input as UNVERIFIED.|
|Automation|Link the exact example to the operation and an independent observation. Include seed, failure and timing cases when applicable.|
|Results|Record the earlier failure where reproducible, the result after the change, the hosts, any unsupported behavior and each unrun check. Distinguish local decisions, server enforcement, simulations and live observations.|

Register each new model driver’s route and owning feature in [the route list](../product/developer-tools/test-world-harness/src/product-journey.ts). The verifier checks ownership. The runner hashes both model documents per affected partition. When a route finishes, the driver records its name and model revision on the scenario.

The [conformance report](../platform/build/workspace-cli-harness/conformance/evaluate.ts) requires this evidence for every route and required feature variant. The scenario and cleanup must pass. A missing driver blocks certification and leaves the owner an open question. Confirm product intent independently of the chart and verify each outcome through an observable effect before wiring it up.

Keep Then assertions explicit. Bind simulations to the [shared scenario target](EXPLORATORY_AND_REGRESSION_TESTING.md#examples).

## Product acceptance evidence

At feature completion, run `bun run walkthrough:changed --list` (use `--base=<commit>` for committed changes) and `bun run walkthrough:coverage <feature>`. Include affected peers, observers, permissions and device variants. Add or revise plans for changed behavior. Record real interactions with `bun run walkthrough:run <id> --small` or `bun run walkthrough:changed`. Keep fast tests independent. Report run IDs, verification results and gaps. Only the human reviewer can approve an execution.

Use `bun run walkthrough:setup` after installing dependencies. The recorder needs Chromium, FFmpeg with drawtext, libass and libvpx, ffprobe, zip and unzip. The reviewer needs a licensed local @heroui-pro/react 1.0.1 package. Set `HEROUI_PRO_DIR` to its installed directory if it is outside the HeroUI cache. Use `bun run walkthrough:all` to record and serve or `bun run walkthrough:review` to open existing captures at [127.0.0.1:4318](http://127.0.0.1:4318/). See `bun run walkthrough:run --help` for the command reference and authoring guide.

Pass a feature file to `bun run walkthrough:run --list` to find its journeys. In Coverage, check the scope of the linked step. A verified checkpoint covers only the recorded interaction. Use the owning functional suite for the remaining rules, including server-only effects. Keep explicit gaps for cases with no observable journey.

For diagnosis, start with `bun run walkthrough:inspect <id>`, then `--step=<step>`, the contact sheet, selected screenshots and sanitized traces. Use video when needed. Review the yellow pointer and press markers in both the individual and composite recordings. Run one stack at a time on a busy machine and retain failed recordings for diagnosis.
