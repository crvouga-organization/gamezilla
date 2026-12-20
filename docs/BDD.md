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

## Product acceptance evidence

At feature completion, run `bun run walkthrough:changed --list` (use `--base=<commit>` for committed changes) and `bun run walkthrough:coverage <feature>`. Include affected peers, observers, permissions and device variants. Add or revise plans for changed behavior. Record real interactions with `bun run walkthrough:run <id> --small` or `bun run walkthrough:changed`. Keep fast tests independent. Report run IDs, verification results and gaps. Only the human reviewer can approve an execution.

Use `bun run walkthrough:setup` after installing workspace dependencies. The recorder needs Chromium, FFmpeg with drawtext, libass and libvpx, ffprobe, zip and unzip. The reviewer needs a licensed local @heroui-pro/react 1.0.1 package. Set `HEROUI_PRO_DIR` to its installed directory if it is outside the HeroUI cache. Use `bun run walkthrough:all` to record and serve or `bun run walkthrough:review` to open existing captures at [127.0.0.1:4318](http://127.0.0.1:4318/). See `bun run walkthrough:run --help` for the command reference and authoring guide.

New recordings show a yellow pointer on each actor’s video and in the composite. The pointer glides between recorded positions and fades while idle. A ring marks clicks, taps and wheel input. Keyboard input highlights the focused control or shows a keyboard symbol for page shortcuts. Checkpoint images stay clean. The recorder saves only actor IDs, timing, interaction types and geometry in `inputs.json`. It omits typed text, keys and selectors. Passive observers have no artificial activity. Historical clips without input data need a fresh run to show these cues.

For diagnosis, start with `bun run walkthrough:inspect <id>`, then `--step=<step>`, the contact sheet, individual screenshots and sanitized traces. Use video only when needed. To check playback without watching, run `bun run walkthrough:inspect solo --decode`. It decodes each actor and composite with FFmpeg and exits unsuccessfully if any track is missing or unreadable. Keep recordings, licensed packages and local feedback out of Git. The walkthrough workflow accepts manual requests and the walkthroughs label on same-repository PRs. It records releases and the monthly sweep separately from the PR gate.

For multiplayer review, run `bun run walkthrough:run solo abort timeout draw rematch --small` to check termination and rematch delivery across two independent rooms, or `bun run walkthrough:run table-draw table-decline puzzle-watch host-away handoff --small` for shared space roles. In the reviewer, compare the same step and actor across builds. A move number can stay unchanged across several match events. Check the result, prompt and available controls on each device.

Run `bun run walkthrough:run seat-race table-return queue-return knight-keys --small` to review competing seat claims, reconnecting to a table or a matched game, and keyboard access. Inspect `seat-race --step=race` for the guest who won the seat. Either guest can win. All three devices must agree before the seat is released. In `queue-return` only the online player sees the match until the waiting player reconnects.

Use `bun run walkthrough:run --list` to find more journeys. Keep a single worker when measuring synchronization on a busy machine. A failed alignment or missing marker invalidates the recording even when every behavior check passes. Rerun the affected IDs on the same build. The reviewer keeps failed attempts in history.

### Reviewing a product specification

Search Coverage for a feature file, a scenario name, a package owner or a gap category. Expand the cases to find the functional suite. A focused link takes you to one recorded step and describes its scope. Check the journey status before reviewing that step. A link can exist before a successful run, and footage for one case leaves the other cases open. Human approval applies only to the reviewed execution.

Use `bun run walkthrough:run specs/runtime/app-updates.feature specs/runtime/reopen-sokoban-position.feature --list` to see which recordings a change needs. Omit `--list` to record them. You can combine paths and journey IDs. A feature with no walkthrough reports the reason and stops the selection before any recording starts.

The CLI and reviewer report the recorded step separately from the specification. A verified step needs a current successful run, at least one checkpoint screenshot and passing checks. A missing or renamed step is unavailable, even when its parent journey passed. The coverage file keeps the step ID and the scope of the observation.

Use `bun run walkthrough:coverage --limit=10` for the inventory, `bun run walkthrough:coverage --status=missing` for unrecorded work, and `bun run walkthrough:coverage --status=unsupported` for rules outside the browser or unsupported product behavior. The machine-readable inventory lives in `.cache/walkthroughs/coverage.json`. A specification's `owner` comes from the workspace's declared spec domains. Run `bun run spec specs/games/game-session-clock.feature` to check the functional rules independently.

Use `bun run walkthrough:run timed-table bullet-warning game-withdrawal --small` to inspect private clock changes, a matched timeout and the end of a game when its host deletes a temporary local account. Use `bun run walkthrough:run guest-carry puzzle-feed guest-limit --small` for offline persistence, feed selection and the guest allowance. Unrated puzzles may increase the number of steps. The idle and clock journeys wait for real deadlines. Audio checks inspect browser audio events. The Playwright videos are silent.

The recorder starts disposable loopback services. Membership flows use the local checkout provider. Catalogue flows use the isolated stack's local team fixture. The storage recovery flow uses only the disposable guest browser's origin-private SQLite files. Never point these fixtures at an existing user profile or deployed service.

For real-time review, run `bun run walkthrough:run flag-bare flag-knight flag-table offline-flag silent-bullet no-premove --small`. The private table uses its available 3+2 control and reports a generic draw. The matched boards give a more specific explanation. The one-minute inbox check observes the entire 15-second delivery window. It covers the non-daily case only. In the live match, premoves are disabled. The standalone board suite covers queues when enabled.

Use `bun run walkthrough:run provider-recovery app-update retry-step offline-grace --small` to inspect recovery. These recordings use local identity providers, the harness's outdated sync protocol, a temporary SQLite write refusal on the guest's device and a disconnected browser clock. The update uses a current build with an older protocol. Day six and day eight are relative to checkout on that device. Neither the server clock nor the recording timeline advances with it. Use `bun run walkthrough:run trial-refund payment-grace expired-payment subscription-deletion plus-credit --small` for the disposable billing simulator and its local webhooks.

For puzzle review, run `bun run walkthrough:run puzzle-mistake puzzle-rules puzzle-handoff one-move --small`. Check the arrow and feedback mark, the alternate chess solutions, progress on the second device and a private Word Tiles playtest. The per-specification scope in Coverage identifies the observed part of each rule. A functional result for a server, standalone component or deployment remains separate evidence.

### Shared outcomes and service conditions

Run `bun run walkthrough:run shared-hearts change-range provider-outage --small` to recreate these journeys. Open `bun run walkthrough:review` and search Coverage by the feature filename. Play step seeks to the relevant observation.

- `shared-victories.feature` opens the result of a one-deal Hearts game. Four accounts join a private table and pass cards. The director reads the four visible hands, uses the game's legal moves to find two tied winners and plays every card through the browser. The actual deal determines the seats and scores. The History step checks the win, loss and draw totals on every device.
- `changing-ranges.feature` opens the two-player wait. The fixture sets local blitz ratings 50 points apart. It applies a wide range, narrows it to five points and retries the earlier request through the matchmaking service. The app displays automatic widening and has no manual range control. The final service change lets the existing searches match. Both browsers must show the same game.
- `unreachable-payment-provider.feature` opens day eight. After a successful local charge, the simulator returns HTTP 503 and the fixture backdates the local membership period and confirmation times. The browser stays online. The walkthrough checks access on days six and eight, the absence of a second purchase offer, and recovery after the simulator resumes. It leaves the provider's paid subscription intact.

These fixtures use the isolated stack's loopback endpoints. The database connection must match the web, API and billing origins of that run. To exercise the other examples in these files, run `bun run task:spec --keep-going specs/games/shared-victories.feature specs/matchmaking/changing-ranges.feature specs/billing/unreachable-payment-provider.feature`.
