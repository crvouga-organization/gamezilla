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
| Cache storage and IndexedDB | none | [web-cache-storage.ts](../platform/system/browser-client/src/web-cache-storage.ts), [web-indexed-db.ts](../platform/system/browser-client/src/web-indexed-db.ts), [clear-web-client-state.ts](../platform/system/browser-client/src/clear-web-client-state.ts) | none | none | Browser tests cover importing and reviewing local games. Storage limits, eviction and deletion across tabs are not simulated. |
| Network | [network-state.ts](../platform/device/device-shared/src/network-state.ts) | [sync-post.ts](../platform/system/browser-client/src/sync-post.ts), [sync-post.actor.ts](../platform/system/browser-client/src/sync-post.actor.ts) | none | none | Simulated by the scenario network, which was never compared with a real browser: silent sockets, requests at page end, CORS preflights and cookies. |
| Focus, input, observers and layout | none | none | none | none | Components reach the document directly and are tested in happy-dom and Storybook. Nothing compares happy-dom with a real browser. |

## Commands

```sh
bun run --cwd platform/system/browser-contract-harness test                   # the model against the contract
bun run --cwd platform/system/browser-contract-harness real                   # real browsers against the contract
bun run --cwd platform/system/browser-contract-harness real --engine firefox --only=locks/
```

`verify-browser-contracts.yml` runs Chromium on each push to `main` and all three browser engines twice a day.

## When a browser surprises you

1. Add a contract case that shows it, with the standard it rests on. Run it in the real browsers.
2. If browsers differ, write the difference into the case and give the model a named property in `browser-kinds.ts`.
3. Fix the model until the same case holds there. Never change the case to fit the model.
4. Fix the product, and keep the scenario that broke it as a regression case.

Playwright's WebKit is not Safari on an iPhone. A case that holds there says nothing certain about a phone.

## Open tabs

Exercise a lazy import from an earlier tab after a traffic switch and again
after rollback. Keep the same URL and bytes. Include a delayed archive and
a missing chunk. Avoid discarding active play or pending local writes on
recovery. See [support windows](EVOLUTIONARY_ARCHITECTURE.md).
