import { CONTRACT_CASES } from './contract-cases';

const PORTS = 'platform/system/browser-shared/src';
export const ADAPTERS = 'platform/system/browser-client/src';
const MODEL = 'platform/system/browser-model-harness/src';

export type BrowserCapability = {
  readonly name: string;
  readonly port: string | null;
  readonly adapters: readonly string[];
  readonly model: string | null;
  readonly proves: readonly string[];
  readonly gap: string;
};

export const BROWSER_CAPABILITIES: readonly BrowserCapability[] = [
  {
    name: 'Kept values: device area and tab area',
    port: `${PORTS}/storage-area.ts`,
    adapters: [`${ADAPTERS}/web-storage-area.ts`],
    model: `${MODEL}/storage-areas.ts`,
    proves: ['storage/'],
    gap: 'Private windows, clearing site data while a tab is open, and the seven days after which Safari removes data are not compared with a real browser.',
  },
  {
    name: 'Private files',
    port: null,
    adapters: [`${ADAPTERS}/web-private-files.ts`],
    model: `${MODEL}/origin-files.ts`,
    proves: ['files/'],
    gap: 'The WebKit that Playwright builds for Linux has no private files, so nothing is proven for Safari. Power loss, a full disk and eviction are simulated from the standard only.',
  },
  {
    name: 'Locks between tabs',
    port: `${PORTS}/tab-locks.ts`,
    adapters: [`${ADAPTERS}/web-tab-locks.ts`],
    model: `${MODEL}/web-locks.ts`,
    proves: ['locks/'],
    gap: 'Shared and stolen locks are not simulated. The product uses neither.',
  },
  {
    name: 'Messages between tabs',
    port: `${PORTS}/tab-channels.ts`,
    adapters: [`${ADAPTERS}/web-tab-channels.ts`],
    model: `${MODEL}/messages.ts`,
    proves: ['channels/'],
    gap: 'None known.',
  },
  {
    name: 'Workers and shared workers',
    port: null,
    adapters: [
      `${ADAPTERS}/web-tab-workers.ts`,
      `${ADAPTERS}/actor-transport.ts`,
    ],
    model: `${MODEL}/browser-workers.ts`,
    proves: ['workers/'],
    gap: 'The model simulates a browser ending a shared worker. The contract cases do not compare that behavior or actor pool reuse with a real browser.',
  },
  {
    name: 'Page lifecycle',
    port: `${PORTS}/page-lifecycle.ts`,
    adapters: [`${ADAPTERS}/web-page-lifecycle.ts`],
    model: `${MODEL}/browser-page.ts`,
    proves: ['lifecycle/'],
    gap: 'Only Chromium can be hidden and frozen by a test. How Safari on a phone suspends a page is not proven.',
  },
  {
    name: 'Timers and the order of tasks',
    port: 'platform/std/clock-shared/src/types.ts',
    adapters: ['platform/std/clock-shared/src/wall-timers.ts'],
    model: `${MODEL}/browser-thread.ts`,
    proves: ['lifecycle/'],
    gap: 'Sleep of the device and jumps of its clock are not compared with a real browser.',
  },
  {
    name: 'Service worker',
    port: null,
    adapters: [`${ADAPTERS}/web-service-workers.ts`],
    model: null,
    proves: [],
    gap: 'Behind an adapter, not simulated.',
  },
  {
    name: 'Cache storage and IndexedDB',
    port: null,
    adapters: [
      `${ADAPTERS}/web-cache-storage.ts`,
      `${ADAPTERS}/web-indexed-db.ts`,
      `${ADAPTERS}/clear-web-client-state.ts`,
    ],
    model: null,
    proves: [],
    gap: 'Browser tests cover importing and reviewing local games. Storage limits, eviction and deletion across tabs are not simulated.',
  },
  {
    name: 'Network',
    port: 'platform/device/device-shared/src/network-state.ts',
    adapters: [`${ADAPTERS}/sync-post.ts`, `${ADAPTERS}/sync-post.actor.ts`],
    model: null,
    proves: [],
    gap: 'Simulated by the scenario network, which was never compared with a real browser: silent sockets, requests at page end, CORS preflights and cookies.',
  },
  {
    name: 'Focus, input, observers and layout',
    port: null,
    adapters: [],
    model: null,
    proves: [],
    gap: 'Components reach the document directly and are tested in happy-dom and Storybook. Nothing compares happy-dom with a real browser.',
  },
];

export const SHARED_PARTS: readonly string[] = [
  `${ADAPTERS}/web-browser-ports.ts`,
  `${ADAPTERS}/maybe-missing.ts`,
  `${ADAPTERS}/resize-notice.ts`,
];

export function casesOf({ proves }: BrowserCapability): readonly string[] {
  return CONTRACT_CASES.flatMap(({ id }) =>
    proves.some((start) => id.startsWith(start)) ? [id] : []
  );
}

const nameOf = (path: string): string => path.split('/').at(-1) ?? path;

const linked = (path: string | null): string =>
  path === null ? 'none' : `[${nameOf(path)}](../${path})`;

export function capabilityDocument(): string {
  const rows = BROWSER_CAPABILITIES.map((capability) => {
    const { name, port, adapters, model, proves, gap } = capability;
    const cases = casesOf(capability).length;
    const contract =
      cases === 0 ? 'none' : `${String(cases)} (\`${proves.join('`, `')}\`)`;
    const reached = adapters.map(linked).join(', ') || 'none';
    return `| ${name} | ${linked(port)} | ${reached} | ${linked(model)} | ${contract} | ${gap} |`;
  });
  return `# What the app needs from a browser

Product code reaches the browser through ports. An adapter is the only place that touches the real thing, and a model plays the same part in scenarios. Contract cases run against both, in Chromium, Firefox and WebKit.

This file is written by \`bun run --cwd platform/system/browser-contract-harness map\`, and a test fails when it no longer fits the code. \`map --users\` also lists who uses each adapter.

| Capability | Port | Adapter | Model | Contract cases | What is not covered |
|---|---|---|---|---|---|
${rows.join('\n')}

## Commands

\`\`\`sh
bun run --cwd platform/system/browser-contract-harness test                   # the model against the contract
bun run --cwd platform/system/browser-contract-harness real                   # real browsers against the contract
bun run --cwd platform/system/browser-contract-harness real --engine firefox --only=locks/
\`\`\`

\`browser-contracts.yml\` runs the real browsers on every pull request that touches these packages, on every such push to \`main\` and twice a day.

## When a browser surprises you

1. Add a contract case that shows it, with the standard it rests on. Run it in the real browsers.
2. If browsers differ, write the difference into the case and give the model a named property in \`browser-kinds.ts\`.
3. Fix the model until the same case holds there. Never change the case to fit the model.
4. Fix the product, and keep the scenario that broke it as a regression case.

Playwright's WebKit is not Safari on an iPhone. A case that holds there says nothing certain about a phone.
`;
}
