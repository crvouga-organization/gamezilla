export const commands = [
  {
    command: 'walkthrough:doctor',
    description: 'Check the available tools and Pro build',
  },
  {
    command: 'walkthrough:all --small --no-review',
    description: 'Generate all recordings without serving',
  },
  {
    command: 'walkthrough:run --list --json',
    description:
      'List typed plans, including actors, screens, outcomes and feature sources',
  },
  {
    command:
      'walkthrough:run product/app-shell/specs/app-updates.feature --list',
    description:
      'Resolve product specification paths to linked journeys. Omit --list to record them.',
  },
  {
    command: 'walkthrough:run inbox live --small',
    description: 'Record only those journeys',
  },
  {
    command: 'walkthrough:full',
    description: 'Record the four-person introduction through game completion',
  },
  {
    command: 'walkthrough:multiplayer',
    description: 'Run all multi-actor plans',
  },
  {
    command:
      'walkthrough:matchmaking, walkthrough:social, walkthrough:spaces, walkthrough:games',
    description: 'Filter the registry by capability',
  },
  {
    command: 'walkthrough:states',
    description:
      'Capture every chapter with its actor checkpoints. Accepts optional journey IDs',
  },
  {
    command: 'walkthrough:changed --base=HEAD~1 --list',
    description:
      'Preview the impact selection. Omit --list to execute. Without --base the comparison starts at HEAD and includes untracked files',
  },
  {
    command: 'walkthrough:coverage --status=missing --limit=12',
    description:
      'Count and list gaps. Pass a feature or journey substring and --json for details',
  },
  {
    command: 'walkthrough:inspect full --step=match',
    description:
      'Inspect timing, screenshots, observations, assertions and diagnostics. Omit --step for a bounded summary or specify --run for a historic execution. Add --decode to check every frame in the composite and each perspective with FFmpeg',
  },
  {
    command: 'walkthrough:review, walkthrough:compare',
    description: 'Serve local recordings or start at the comparison tab',
  },
  {
    command: 'walkthrough:run --finalize --run=<run>',
    description:
      'After a local recorder exits unexpectedly, mark the interrupted run failed and rebuild its composite when measured actor videos are available.',
  },
  {
    command: 'walkthrough:clean --days=30',
    description:
      'Explicitly delete expired runs. Protect running and annotated runs including approvals. Refuse cleanup if any manifest is unreadable or incomplete',
  },
];
export const sections = [
  {
    title: 'Prepare a checkout',
    paragraphs: [
      'Use this repository’s Bun and Node versions and local product stack prerequisites. Install from the committed lockfile. You also need Git, FFmpeg with drawtext, libass and libvpx, ffprobe, zip, unzip and the system libraries for headless Chromium. No production identity or cloud account is needed.',
      'The review workspace requires the licensed @heroui-pro/react 1.0.1 distribution, alongside HeroUI 3.2.9 and React 19. Resolve it from a local installation, the existing ~/.heroui/cache/react/1.0.1 cache, or set HEROUI_PRO_DIR to the package directory containing its package.json. The build checks its name and version, then links the local copy into ignored node_modules. On machines without the package, CI checks only the component props the reviewer consumes using local type declarations. These declarations cannot render the reviewer. It does not request credentials, install private code remotely or validate licensing rights. Do not redistribute this package, the review build or a credentials file.',
      "Setup generates the runtime registry and installs Playwright's Chromium shell in the checkout. Doctor checks the recording tools, launches Chromium and builds the reviewer. Use --capture-only with setup or doctor on a recorder without a Pro installation. The walkthrough:all command runs each journey, publishes the coverage report, then serves the library, including failed runs. A run with failures sets a nonzero exit status. Stop the HTTP server with Ctrl+C.",
    ],
  },
  {
    title: 'Select a run',
    paragraphs: [
      'The default is one stack at a time, 1920 × 1080 per desktop, 1100 ms of presentation pacing per step and H.264 CRF 21. Use --small for 1280 × 720, --pace=1500, --crf=24 or --jobs=2 as appropriate. Use --shard=2/6 to record one of six equal parts. Three concurrent stacks can saturate a developer machine and invalidate recordings. Each actor of a journey always runs at the same time as its peers. Use walkthrough:run crowd --actors=5 for 3–8 people. Phone and tablet profiles use Chromium touch emulation at 390 × 844 and 820 × 1180.',
    ],
  },
  {
    title: 'What to watch',
    paragraphs: [
      'full follows four local sign-ins, handles, search and acceptance, separate spaces, a hosted chess invitation and resignation, a host search, a watched match with a third browser, checkmate and space closure. Devon stays independent. live joins from a friend’s live indicator. inbox, decline, remove and block cover the other social decisions.',
      'crowd covers concurrent arrivals, departure, network interruption, reconnection, refresh and closure. manage exercises guest permissions, renaming, removal and re-entry. invitation declines a seat.',
      'pairs, solo, cancel, clocks, recovery, timeout, abort, connect, four and pong exercise independent queues, incompatible clocks, abort and resignation, a completed Connect Four match, four-seat Hearts and real-time Pong.',
      'add-person separates lobby access from joining. space-links and missing-space distinguish a stopped space from an unknown one. host-away shows how voluntary offline mode affects joining. handoff signs one person into two separate browser sessions and transfers control both ways.',
      'shared-pool follows one search and one match through a change of device. blocked-pool shows how blocking affects the queue, then pairs the eligible players. logout-all checks two sessions on one account and one unrelated player. logout-away signs out offline and returns to the same profile.',
      'offline-space follows a disconnected host into a second lobby. leave-away lets a member leave while the host is offline. guest-spaces shows two spaces hosted for free. subscription-spaces checks both spaces again after an optional trial started in Settings.',
      'live-mobile and solo-mobile use a dark phone layout. table-draw-tablet adds an observer to the tablet view. The recorder uses Chromium with touch emulation.',
      'In seat-race, watch two guests compete for Black, then see the winner release the seat. In table-return, follow a move made while the guest is offline, the guest’s return, and the empty seat in a rematch after departure.',
      'In queue-return, compare the private rating range, the offline search and the game that Basil sees first. In knight-keys, inspect focus, the accessible destination label, the change of turn and the draw offer.',
      'In table-draw a third person watches two players agree to a draw. table-decline continues with e4. bot-review, bot-reload and offline-bot check local play, move history and recovery. bot-chess960 chooses Chess960 and reviews a game from a shuffled back row. In matchmaking, first-move, draw, rematch, game-record, daily and review-board cover decisions after pairing, swapped sides, finding a new opponent, records, a daily clock and board orientation.',
      'castling, en-passant and promotions show both orientations, including a knight underpromotion. Compare the automatic draws in repetition and stalemate with an agreed draw. daily-turn and daily-result show the recipients’ inboxes beside an unrelated third host’s inbox.',
      'standings and void-result compare both players’ profiles after a resignation and an abort. Check recent results, total wins and the order of the two players on each leaderboard.',
      'trick follows all four Hearts hands. fleets covers private setup and shots, walls shows Quoridor wall placement, racks shows Word Tiles exchanges, quad follows four Light Cycles riders and rally takes Pong to the final score. The introductory game journeys stay available for shorter reviews.',
      'quoridor-return compares the position after minimizing, reopening and canceling resignation. connect-bot follows three replies. word-tiles-3, word-tiles-4, light-cycles-3 and light-cycles-4 check the selected seats. pong-offline starts a game after disconnection. pong-watch shows both paddles on a shared keyboard and a separate spectator.',
      'puzzle, puzzle-watch, puzzle-help and puzzle-skip follow a solver and a late spectator, staged hints, a reveal and a skipped attempt. warehouse and courtyard solve starter puzzles. editions and offline-publish use separate author and player devices to review positions, publication and recovery in Numberlink and Sokoban.',
      'offline-request and offline-name follow changes across a network interruption. work-offline demonstrates the preference and the command palette. volume and resize-desktop, resize-mobile and resize-tablet check saved preferences and controls across different window sizes. feedback uses a draft and discards it locally.',
      'loading, apple, returning, handles, account, denied, privacy, settings, plans, diagnostics and legal cover guest and account surfaces, dark mobile and tablet layouts, identity consent, device management, restrictions, pricing, bookmarks and legal pages. No actual purchase, account deletion or personal data export occurs.',
      "The supported queue belongs to the searcher. Friends in the host's space can watch. The game starts directly on a compatible pairing. An invitation to a hosted seat is a separate decision. A host who stops a space closes it. The registry lists unsupported assumptions separately. A spec file can represent many independent rules. The Coverage tab inventories literal shell and app-module client routes plus the scenarios in product feature files, including cases that still lack evidence. A source association is a lead for review. Only the actual checkpoint assertions have a verification result. Dynamic route generation, engine-only rules and visual equivalence need human judgment.",
    ],
  },
  {
    title: 'Review a run',
    paragraphs: [
      'Use Library to search, filter or include history. Copy local link preserves the execution, perspective and playback time. A link like /#watch?scenario=full&step=match&actor=B opens the latest matching journey. States opens the matching actor and timestamp. The timeline jumps to step starts. Use the bracket keys for adjacent checkpoints, Space to play or pause, and Escape to return when focus is outside controls. Use native video controls for full-screen viewing. The roster highlights actors acting in each step. Select a screenshot for the actor at capture time, or open the full-size still. The diagnostics panel links timing, the JSON manifest, contact sheet and sanitized per-actor traces.',
      'Watch the yellow pointer move between recorded targets. A ring marks a press, tap or scroll. An outline identifies the focused control, and a keyboard icon marks page shortcuts. Previous input and Next input pause on the cue for the selected perspective. Each actor has an independent pointer. Still images stay clear for comparison.',
      'Compare selects runs from the same journey. Pick a reference and match by step identifier and actor. The wipe and independent video positions reflect the two checkpoint times. Different board assignments, animation, clocks and live names can differ between runs. Changed files are potential causes. Uncommitted snapshots record changed paths, so a comparison within one commit may include files common to both snapshots.',
      'Add an observation or request changes at a step. Copy a saved observation into an engineering task. Human approval requires the explicit confirmation control and applies only to that execution. A failed assertion stays failed. Feedback is local to this checkout and the server binds to loopback.',
    ],
  },
  {
    title: 'Review a product rule',
    paragraphs: [
      'Search Coverage for a feature file, scenario name or package owner. Run bun run walkthrough:run product/friends/specs/first-play.feature --list to see the linked journeys. Omit --list to record them. The linked checkpoint needs a current successful recording, passing checks and a screenshot. Inspect its stated scope before drawing conclusions about other rules in the file.',
      'In first-play, follow three people from Spaces through sign-in and profile setup. Basil becomes friends with both Alice and Clara. Look for Clara in Alice’s suggestions and check the request on Clara’s device. In report-player, compare the confirmation and empty search. The functional suite separately checks server receipt and the absence of report evidence on either device.',
      'Use walkthrough:coverage --status=missing or --status=unsupported to narrow the inventory in .cache/walkthroughs/coverage.json. Run bun run spec product/play/specs/game-session-clock.feature to check the functional rules independently.',
      'Use timed-table, bullet-warning, game-withdrawal, flag-bare, flag-knight, flag-table and offline-flag for clock and departure outcomes. Waits use real deadlines. The private 3+2 table shows a generic draw. Matched boards give more detail. silent-bullet checks a 15-second inbox window for a non-daily game. Browser audio checks use events because Playwright recordings are silent.',
      'Compare guest-carry, puzzle-feed and guest-resume for offline persistence, feed selection and reloading a rated attempt. guest-puzzles continues past twenty rated puzzles without signing in. Unrated puzzles can add steps. Use puzzle-mistake, puzzle-rules, puzzle-handoff and one-move to review hints, alternate solutions and device changes.',
    ],
  },
  {
    title: 'Local services and shared outcomes',
    paragraphs: [
      'Use disposable loopback services and clean browser profiles. Catalogue flows use a local team fixture. provider-recovery uses local sign-in, app-update uses an older sync protocol and retry-step temporarily blocks a guest SQLite write. offline-grace advances only the disconnected browser clock. Compare trial-refund, payment-grace and expired-payment for subscription outcomes.',
      'In shared-hearts, compare the four visible hands and the final score of a one-deal game. In change-range, local blitz ratings differ by 50 points. The service narrows the search to five points, replays the earlier request and then widens it. The UI shows automatic widening. Check that both players enter the same game.',
      'In provider-outage, a local charge succeeds before the simulator returns HTTP 503. The fixture backdates subscription and confirmation times while the browser stays online. Compare day six, day eight and provider recovery. Watch for an incorrect second purchase offer.',
      'Only use the database and web, API and billing origins of the same isolated run. For the remaining rules run bun run task:spec --keep-going product/play/specs/shared-victories.feature platform/matchmaking/specs/changing-ranges.feature product/billing/specs/unreachable-payment-provider.feature.',
    ],
  },
  {
    title: 'Recording and evidence',
    paragraphs: [
      'Each plan uses a new isolated product stack, data directory, local provider emulators, production-preview web build and real API and live updates. Actors have separate Playwright contexts, UTC and en-US locale. Local accounts use reserved example.test addresses. Backend session IDs, legal seat choices, generated guest names and clocks remain live. Never point this tooling at a deployed environment.',
      "Recordings live under .cache/walkthroughs/<revision>/<scenario>/<execution>/. The revision includes a local product-diff fingerprint on a dirty checkout. The versioned manifest is saved on each step and after composition. It indexes the composite MP4, annotated per-actor WebM files and inputs.json, JPEG stills and thumbnails, contact sheet and zipped traces. Per-run feedback lives in feedback.json. The shared coverage.json indexes the latest state. CI uploads these files on demand, on the same-repository walkthroughs PR label, on a published release and monthly, with three-day retention. Extract the artifact's revision folders under the same local cache root. No recordings, traces, Pro sources or UI builds belong in Git.",
      'The input log stores actor, time, event type and geometry. It omits selectors, key names and field contents. FFmpeg adds cues to the actor videos before combining them. Idle observers and older recordings without events do not show simulated actions. Run a journey again to capture missing input data.',
      'The recorder places color markers in blank pages outside the product journey. It samples each WebM at 25 fps, measures the initial offset against a shared monotonic clock and checks the end marker independently. The MP4 trims the lead-in, pads unequal ends, preserves actor order and adds labeled bars and step timing. A missing marker, more than 240 ms of measured track drift, a composite duration difference of 90 ms or more, missing actors or unexpected dimensions fails validation. This checks endpoints, not the simultaneity of every browser paint. The original WebMs include calibration at either end. Normal playback starts at the measured offset. Action traces retain timing and redacted titles, omitting network bodies, parameters, DOM snapshots, browser storage and sources. Treat all local captures as internal data.',
    ],
  },
  {
    title: 'Extending the library',
    paragraphs: [
      "Define a plan with journey in the registry and implement its perform method with Director.step, together and the typed actor helpers. Use stable step IDs across versions. Reuse the repository's semantic handles and journey gestures. Wait on the UI, include observable assertions in every step, record unaffected actors and leave pacing to the recorder. Add source mappings and change-impact tests. Keep product behavior and the fast test path independent of the recorder. The React reviewer consumes only the artifact contracts and serves its own HeroUI theme.",
      'Run bun test apps/developer-console/tests/walkthroughs platform/build/workspace-cli-harness/scripts/package-boundaries.test.ts apps/stack/scripts/development-web-startup.test.ts. Run bun apps/developer-console/tests/walkthroughs/review-smoke.ts separately against a populated reviewer with at least two flagship runs to exercise the browser. For agent diagnosis, start with the bounded CLI result, then the step, contact sheet, selected screenshot, trace and diagnostics. Inspect video only if needed.',
    ],
  },
];
