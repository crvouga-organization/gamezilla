import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IncompatibleReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { parseRegressionCase } from '@pkgs/regression-testing-harness-ts/regression-case';
import { readRegressionCorpus } from '@pkgs/regression-testing-harness-ts/regression-corpus-files';
import { OVERDRAWN } from './till-fixture';

const CASE = {
  schema: 'gamezilla.regression-case',
  version: 1,
  id: 'till-owes-money',
  summary: 'Taking more than the till holds put it in debt.',
  invariant: null,
  issue: null,
  failedAt: 'a'.repeat(40),
  stepsBeforeFailure: 1,
  supersededBy: null,
  replay: {
    schema: 'gamezilla.scenario-replay',
    version: 1,
    fingerprint: '0123456789abcdef',
    scenario: OVERDRAWN,
  },
} as const;

const folders: string[] = [];

function folderWith(name: string, value: unknown): string {
  const folder = mkdtempSync(join(tmpdir(), 'regression-corpus-'));
  folders.push(folder);
  writeFileSync(join(folder, name), JSON.stringify(value));
  return folder;
}

afterEach(() => {
  for (const folder of folders.splice(0))
    removeTree(folder, { whenLocked: 'leave' });
});

test('a case is read from the file that carries its id', () => {
  const folder = folderWith('till-owes-money.json', CASE);
  expect(readRegressionCorpus(folder)).toEqual([parseRegressionCase(CASE)]);
  expect(readRegressionCorpus(join(folder, 'missing'))).toEqual([]);
});

test('a file named after another case is refused', () => {
  const folder = folderWith('something-else.json', CASE);
  expect(() => readRegressionCorpus(folder)).toThrow(
    'something-else.json holds the regression case till-owes-money'
  );
});

test.each<[string, Record<string, unknown>, string]>([
  ['a newer format', { version: 2 }, 'format 2, this checkout reads format 1'],
  ['another schema', { schema: 'x' }, 'it is not a gamezilla.regression-case'],
])('%s is incompatible, not fixed', (_name, changes, message) => {
  const read = () => parseRegressionCase({ ...CASE, ...changes });
  expect(read).toThrow(IncompatibleReplay);
  expect(read).toThrow(message);
});

test.each<[string, Record<string, unknown>]>([
  ['id', { id: 'Till Owes Money' }],
  ['summary', { summary: ' ' }],
  ['failedAt', { failedAt: 'main' }],
  ['stepsBeforeFailure', { stepsBeforeFailure: -1 }],
  ['fingerprint', { replay: { ...CASE.replay, fingerprint: null } }],
])('a case with a bad %s is refused', (field, changes) => {
  expect(() => parseRegressionCase({ ...CASE, ...changes })).toThrow(field);
});
