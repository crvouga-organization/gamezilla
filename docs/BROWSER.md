# What the app needs from a browser

Product code reaches the browser through ports. An adapter is the only place that touches the real thing, and a model plays the same part in scenarios. Contract cases run against both, in Chromium, Firefox and WebKit.

This file is written by `bun run --cwd pkgs/browser-contract-harness-ts map`, and a test fails when it no longer fits the code. `map --users` also lists who uses each adapter.

| Capability | Port | Adapter | Model | Contract cases | What is not covered |
|---|---|---|---|---|---|
| Kept values: device area and tab area | [storage-area.ts](../pkgs/browser-root-shared-ts/src/storage-area.ts) | [web-storage-area.ts](../pkgs/browser-client-ts/src/web-storage-area.ts) | [storage-areas.ts](../pkgs/browser-model-harness-ts/src/storage-areas.ts) | 9 (`storage/`) | Private windows, clearing site data while a tab is open, and the seven days after which Safari removes data are not compared with a real browser. |
| Private files | none | [web-private-files.ts](../pkgs/browser-client-ts/src/web-private-files.ts) | [origin-files.ts](../pkgs/browser-model-harness-ts/src/origin-files.ts) | 10 (`files/`) | The WebKit that Playwright builds for Linux has no private files, so nothing is proven for Safari. Power loss, a full disk and eviction are simulated from the standard only. |
| Locks between tabs | [tab-locks.ts](../pkgs/browser-root-shared-ts/src/tab-locks.ts) | [web-tab-locks.ts](../pkgs/browser-client-ts/src/web-tab-locks.ts) | [web-locks.ts](../pkgs/browser-model-harness-ts/src/web-locks.ts) | 13 (`locks/`) | Shared and stolen locks are not simulated. The product uses neither. |
| Messages between tabs | [tab-channels.ts](../pkgs/browser-root-shared-ts/src/tab-channels.ts) | [web-tab-channels.ts](../pkgs/browser-client-ts/src/web-tab-channels.ts) | [messages.ts](../pkgs/browser-model-harness-ts/src/messages.ts) | 3 (`channels/`) | None known. |
| Workers and shared workers | none | [web-tab-workers.ts](../pkgs/browser-client-ts/src/web-tab-workers.ts) | [browser-workers.ts](../pkgs/browser-model-harness-ts/src/browser-workers.ts) | 5 (`workers/`) | A shared worker that the browser ends on its own is simulated and not compared. |
| Page lifecycle | [page-lifecycle.ts](../pkgs/browser-root-shared-ts/src/page-lifecycle.ts) | [web-page-lifecycle.ts](../pkgs/browser-client-ts/src/web-page-lifecycle.ts) | [browser-page.ts](../pkgs/browser-model-harness-ts/src/browser-page.ts) | 9 (`lifecycle/`) | Only Chromium can be hidden and frozen by a test. How Safari on a phone suspends a page is not proven. |
| Timers and the order of tasks | [types.ts](../pkgs/clock-shared-ts/src/types.ts) | [wall.ts](../pkgs/clock-shared-ts/src/wall.ts) | [browser-thread.ts](../pkgs/browser-model-harness-ts/src/browser-thread.ts) | 9 (`lifecycle/`) | Sleep of the device and jumps of its clock are not compared with a real browser. |
| Service worker | none | [web-service-workers.ts](../pkgs/browser-client-ts/src/web-service-workers.ts) | none | none | Behind an adapter, not simulated. |
| Cache storage and IndexedDB | none | [web-cache-storage.ts](../pkgs/browser-client-ts/src/web-cache-storage.ts), [clear-web-client-state.ts](../pkgs/browser-client-ts/src/clear-web-client-state.ts) | none | none | Behind an adapter, not simulated. The product only clears them. |
| Network | [network-state.ts](../pkgs/device-shared-ts/src/network-state.ts) | none | none | none | Simulated by the scenario network, which was never compared with a real browser: silent sockets, requests at page end, CORS preflights and cookies. |
| Focus, input, observers and layout | none | none | none | none | Components reach the document directly and are tested in happy-dom and Storybook. Nothing compares happy-dom with a real browser. |

## Commands

```sh
bun run --cwd pkgs/browser-contract-harness-ts test                   # the model against the contract
bun run --cwd pkgs/browser-contract-harness-ts real                   # real browsers against the contract
bun run --cwd pkgs/browser-contract-harness-ts real --engine firefox --only=locks/
```

`browser-contracts.yml` runs the real browsers on every pull request that touches these packages, on every such push to `main` and twice a day.

## When a browser surprises you

1. Add a contract case that shows it, with the standard it rests on. Run it in the real browsers.
2. If browsers differ, write the difference into the case and give the model a named property in `browser-kinds.ts`.
3. Fix the model until the same case holds there. Never change the case to fit the model.
4. Fix the product, and keep the scenario that broke it as a regression case.

Playwright's WebKit is not Safari on an iPhone. A case that holds there says nothing certain about a phone.
