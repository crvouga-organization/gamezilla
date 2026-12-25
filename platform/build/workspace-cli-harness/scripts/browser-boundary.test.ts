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
  { pkg = 'product/play/a-client', category = 'client', exceptions = {} } = {}
): readonly string[] {
  return browserBoundaryViolations({
    pkg,
    category,
    exceptions,
    files: [{ path: 'src/a.ts', text }],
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
  expect(check(declared)).toHaveLength(1);
  expect(check(declared, { pkg: 'platform/system/browser-client' })).toEqual(
    []
  );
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
