import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ADAPTERS,
  BROWSER_CAPABILITIES,
  capabilityDocument,
  casesOf,
  SHARED_PARTS,
} from '../src/capability-map';
import { CONTRACT_CASES } from '../src/contract-cases';

const ROOT = join(import.meta.dir, '../../../..');

test('docs/BROWSER.md is what the code says, else `bun run --cwd platform/system/browser-contract-harness map`', () => {
  const written = readFileSync(join(ROOT, 'docs/BROWSER.md'), 'utf8');
  expect(written).toBe(capabilityDocument());
});

test('the map names only files that exist', () => {
  const named = BROWSER_CAPABILITIES.flatMap(({ port, adapters, model }) =>
    [port, ...adapters, model].filter((path) => path !== null)
  );
  expect(named.filter((path) => !existsSync(join(ROOT, path)))).toEqual([]);
});

test('every adapter belongs to a capability', () => {
  const known = [
    ...SHARED_PARTS,
    ...BROWSER_CAPABILITIES.flatMap(({ adapters }) => adapters),
  ];
  const adapters = readdirSync(join(ROOT, ADAPTERS));
  expect(
    adapters.filter((name) => !known.includes(`${ADAPTERS}/${name}`))
  ).toEqual([]);
});

test('a model is backed by contract cases, and every case by a capability', () => {
  const unproven = BROWSER_CAPABILITIES.filter((capability) => {
    const hasCases = casesOf(capability).length > 0;
    return hasCases !== (capability.model !== null);
  });
  expect(unproven).toEqual([]);
  const covered = new Set(BROWSER_CAPABILITIES.flatMap(casesOf));
  expect(CONTRACT_CASES.filter(({ id }) => !covered.has(id))).toEqual([]);
});
