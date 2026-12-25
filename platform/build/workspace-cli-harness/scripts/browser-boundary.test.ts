import { expect, test } from 'bun:test';
import {
  BROWSER_EXCEPTIONS,
  browserBoundaryViolations,
  MAX_BROWSER_EXCEPTIONS,
} from './browser-boundary';
import type { Capability } from './determinism-catalog';
import { determinismViolations } from './determinism-policy';
import { capabilityUses } from './determinism-uses';

const READS: readonly (readonly [string, Capability])[] = [
  ['localStorage.getItem("k")', 'storage'],
  ['navigator.storage.getDirectory()', 'storage'],
  ['navigator.locks.request("x", () => {})', 'coordination'],
  ['navigator.serviceWorker.ready', 'coordination'],
  ['new BroadcastChannel("x")', 'coordination'],
  ['new SharedWorker("/x.js")', 'coordination'],
  ['new Worker("/x.js")', 'coordination'],
  ['document.visibilityState', 'lifecycle'],
  ['(d) => d.addEventListener("visibilitychange", f)', 'lifecycle'],
  ['window.addEventListener("pagehide", f)', 'lifecycle'],
  ['addEventListener("beforeunload", f)', 'lifecycle'],
  ['window.onpageshow = f', 'lifecycle'],
];

function check(
  text: string,
  {
    pkg = 'product/play/a-client',
    category = 'client',
    exceptions = {},
    path = 'src/a.ts',
  } = {}
): readonly string[] {
  return browserBoundaryViolations({
    pkg,
    category,
    exceptions,
    files: [{ path, text }],
  });
}

test.each(READS)('%s is a browser %s use', (text, capability) => {
  const uses = capabilityUses([{ path: 'src/a.ts', text: `void (${text});` }]);
  expect(uses.map((use) => use.capability)).toContain(capability);
});

test.each(READS)('%s fails without and with a marker', (text, capability) => {
  const undeclared = determinismViolations({
    category: 'client',
    wallModules: {},
    files: [{ path: 'src/a.ts', text: `void (${text});` }],
    importedCapabilities: () => [],
  });
  expect(undeclared.join('\n')).toContain(`the ${capability} capability`);
  const declared = `// @io-wall-ok ${capability}\nvoid (${text});`;
  expect(check(declared)).toContainEqual(
    expect.stringContaining('reaches the browser')
  );
  const path = text.includes('BroadcastChannel')
    ? 'src/web-tab-channels.ts'
    : 'src/web-tab-workers.ts';
  expect(
    check(declared, { pkg: 'platform/system/browser-client', path })
  ).toEqual([]);
  expect(check(declared, { category: 'server' })).toEqual([]);
});

test('an exception allows one file, and goes when the file no longer needs it', () => {
  const exceptions = { 'product/play/a-client/src/a.ts': 'a reason' };
  expect(
    check('// @io-wall-ok storage\nlocalStorage.clear();', { exceptions })
  ).toEqual([]);
  expect(check('export {};', { exceptions })).toEqual([
    expect.stringContaining('delete its exception'),
  ]);
});

test('an event of the same name elsewhere is not a page lifecycle', () => {
  expect(
    capabilityUses([
      { path: 'src/a.ts', text: 'game.on("resume", f); game.freeze();' },
    ])
  ).toEqual([]);
});

test('the list of exceptions only shrinks and every entry says why', () => {
  const reasons = Object.values(BROWSER_EXCEPTIONS);
  expect(reasons).toHaveLength(MAX_BROWSER_EXCEPTIONS);
  for (const reason of reasons) expect(reason.length).toBeGreaterThan(40);
});

test.each([
  'new Worker(url)',
  'const W = window.SharedWorker; new W(url)',
  'new self["Worker"](url)',
  'const { Worker: W } = globalThis',
  'new MessageChannel()',
  'new BroadcastChannel("sync")',
  'const handle: MessagePort = port',
  'function leak(): Worker { return worker }',
  'port?.postMessage(data)',
  'self["postMessage"](data)',
  'new SharedArrayBuffer(4)',
  'Atomics.load(buffer, 0)',
  'import { startWorker as spawn } from "@platform/browser-client/web-tab-workers"',
  'export * from "@platform/browser-client/web-tab-workers"',
  'import("@platform/browser-client/web-tab-workers")',
  'import type { Worker as W } from "node:worker_threads"',
  'const threads = require("worker_threads")',
  'import Runner from "./simulation?worker"',
])('raw transport stays behind an adapter: %s', (text) => {
  for (const category of ['client', 'shared', 'isomorphic']) {
    expect(check(text, { category })).toContainEqual(
      expect.stringContaining('src/a.ts:1: raw ')
    );
  }
});

test('worker access is scoped to the exact adapter and primitive', () => {
  const pkg = 'platform/system/browser-client';
  const path = 'src/web-tab-workers.ts';
  expect(check('new Worker(url)', { pkg, path })).toEqual([]);
  expect(check('new MessageChannel()', { pkg, path })).toHaveLength(1);
  expect(check('new Worker(url)', { pkg })).toHaveLength(1);
  expect(
    check('new Worker(url)', {
      exceptions: { 'product/play/a-client/src/a.ts': 'legacy' },
    })
  ).toContainEqual(expect.stringContaining('raw Worker'));
  expect(
    check(
      'import { startWorker } from "@platform/browser-client/web-tab-workers"',
      {
        pkg: 'platform/sql/sql-client-sqlite-web-client',
        path: 'src/spawn-sqlite-worker.ts',
      }
    )
  ).toEqual([]);
});

test('worker policy ignores prose, actor messages and test fixtures', () => {
  expect(
    check('// new Worker(url)\nactor.send("postMessage", { label: "Worker" })')
  ).toEqual([]);
  expect(check('new Worker(url)', { path: 'tests/worker.test.ts' })).toEqual(
    []
  );
  expect(check('new Worker(url)', { category: 'harness' })).toEqual([]);
});
