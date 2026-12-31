# What the app needs from a browser

Product code reaches the browser through ports. An adapter is the only place that touches the real thing, and a model plays the same part in scenarios. Contract cases run against both, in Chromium, Firefox and WebKit.

This file is written by `bun run --cwd platform/system/browser-contract-harness map`, and a test fails when it no longer fits the code. `map --users` also lists who uses each adapter.

| Capability | Port | Adapter | Model | Contract cases | What is not covered |
|---|---|---|---|---|---|
| Kept values: device area and tab area | [storage-area.ts](../platform/system/browser-shared/src/storage-area.ts) | [web-storage-area.ts](../platform/system/browser-client/src/web-storage-area.ts) | [storage-areas.ts](../platform/system/browser-model-harness/src/storage-areas.ts) | 9 (`storage/`) | Private windows, clearing site data while a tab is open, and the seven days after which Safari removes data are not compared with a real browser. |
| Private files | none | [web-private-files.ts](../platform/system/browser-client/src/web-private-files.ts) | [origin-files.ts](../platform/system/browser-model-harness/src/origin-files.ts) | 10 (`files/`) | The WebKit that Playwright builds for Linux has no private files, so nothing is proven for Safari. Power loss, a full disk and eviction are simulated from the standard only. |
| Locks between tabs | [tab-locks.ts](../platform/system/browser-shared/src/tab-locks.ts) | [web-tab-locks.ts](../platform/system/browser-client/src/web-tab-locks.ts) | [web-locks.ts](../platform/system/browser-model-harness/src/web-locks.ts) | 13 (`locks/`) | Shared and stolen locks are not simulated. The product uses neither. |
| Messages between tabs | [tab-channels.ts](../platform/system/browser-shared/src/tab-channels.ts) | [web-tab-channels.ts](../platform/system/browser-client/src/web-tab-channels.ts) | [messages.ts](../platform/system/browser-model-harness/src/messages.ts) | 3 (`channels/`) | None known. |
| Workers and shared workers | none | [web-tab-workers.ts](../platform/system/browser-client/src/web-tab-workers.ts), [actor-transport.ts](../platform/system/browser-client/src/actor-transport.ts) | [browser-workers.ts](../platform/system/browser-model-harness/src/browser-workers.ts) | 5 (`workers/`) | The model simulates a browser ending a shared worker. The contract cases do not compare that behavior or actor pool reuse with a real browser. |
| Page lifecycle | [page-lifecycle.ts](../platform/system/browser-shared/src/page-lifecycle.ts) | [web-page-lifecycle.ts](../platform/system/browser-client/src/web-page-lifecycle.ts) | [browser-page.ts](../platform/system/browser-model-harness/src/browser-page.ts) | 9 (`lifecycle/`) | Only Chromium can be hidden and frozen by a test. How Safari on a phone suspends a page is not proven. |
| Timers and the order of tasks | [types.ts](../platform/std/clock-shared/src/types.ts) | [wall-timers.ts](../platform/std/clock-shared/src/wall-timers.ts) | [browser-thread.ts](../platform/system/browser-model-harness/src/browser-thread.ts) | 9 (`lifecycle/`) | Sleep of the device and jumps of its clock are not compared with a real browser. |
| Service worker | none | [web-service-workers.ts](../platform/system/browser-client/src/web-service-workers.ts) | none | none | Behind an adapter, not simulated. |
| Cache storage and IndexedDB | none | [web-cache-storage.ts](../platform/system/browser-client/src/web-cache-storage.ts), [clear-web-client-state.ts](../platform/system/browser-client/src/clear-web-client-state.ts) | none | none | Behind an adapter, not simulated. The product only clears them. |
| Network | [network-state.ts](../platform/device/device-shared/src/network-state.ts) | [sync-post.ts](../platform/system/browser-client/src/sync-post.ts), [sync-post.actor.ts](../platform/system/browser-client/src/sync-post.actor.ts) | none | none | Simulated by the scenario network, which was never compared with a real browser: silent sockets, requests at page end, CORS preflights and cookies. |
| Focus, input, observers and layout | none | none | none | none | Components reach the document directly and are tested in happy-dom and Storybook. Nothing compares happy-dom with a real browser. |

## Commands

```sh
bun run --cwd platform/system/browser-contract-harness test                   # the model against the contract
bun run --cwd platform/system/browser-contract-harness real                   # real browsers against the contract
bun run --cwd platform/system/browser-contract-harness real --engine firefox --only=locks/
```

`browser-contracts.yml` runs the real browsers on every pull request that touches these packages, on every such push to `main` and twice a day.

## When a browser surprises you

1. Add a contract case that shows it, with the standard it rests on. Run it in the real browsers.
2. If browsers differ, write the difference into the case and give the model a named property in `browser-kinds.ts`.
3. Fix the model until the same case holds there. Never change the case to fit the model.
4. Fix the product, and keep the scenario that broke it as a regression case.

Playwright's WebKit is not Safari on an iPhone. A case that holds there says nothing certain about a phone.

## Game files

In History and stats download all your games for this game and mode on this device, or download one from its replay menu. Load older games first to sync other devices' records. The bulk file excludes watched games and ignores search and Saved filters. Files omit identities, private hands, setup choices and revealed fleets. Dates and moves may still identify a game.

Guests can open a file in the same game's history or paste chess PGN. Choose a game number and replay without uploading or saving. Files allow 8 MiB and 50,000 games. Each entry allows 262,144 characters and 2,048 moves.

- Chess uses anonymous seven-tag PGN, SAN, result and optional SetUp/FEN. Separate games with a blank line before the next Event tag. Replay keeps the main line. Bare moves work too.
- Other games use UTF-8 JSON Lines, one object per line. Fields are version (1), game (rules ID), endedAt (UTC ISO string or null), result (won, draw or aborted), winners (side keys), position (final public board text) and moves (ordered objects with label and optional public action string). Reconstruct moves from position and actions with the matching rules. Real-time games carry just the final state.

## Proposed public reads

Design only. Keep access disabled until the existing edge can reject strangers and enforce a global hard cap before any metered work, including retries, logging and cache hits. Regional limits and billing alerts alone cannot guarantee that.

- GET /v1/players/{handle} returns only the opted-in handle and display name. GET /v1/players/{handle}/games returns up to ten anonymous game files, newest first, with an expiring opaque cursor. Require public finished games and every player's explicit consent. Exclude restricted accounts and private spaces. Use identical 404s for hidden and absent profiles.
- Require manually issued short-lived client certificates at ingress. Block direct origins. Limit each developer to 10/minute and 1,000/day across keys, globally 100,000/month. Recheck grants and reserve quotas atomically in existing Postgres. Fail closed. Revoke scrapers. Use indexed bounded scans and timeouts. Private caches must revalidate consent and deletion before any ETag 304.
- At [Workers](https://developers.cloudflare.com/workers/platform/pricing/) overages ($0.30/M calls and $0.02/M CPU ms), 5 ms costs $0.0000004 including invocation. Add 32 KiB database traffic at [PlanetScale US East](https://planetscale.com/pricing?region=us-east) $0.06/GB for about $0.00000237 total per call or $0.24/month at cap beyond fixed plans. Verify CPU, wire bytes, capacity and enforcement costs before launch.
