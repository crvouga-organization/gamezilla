import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import { sensitiveKinds } from '@product/competitive-intelligence-shared/sensitive-text';
import { allPages, integrityProblems } from '../scripts/publication';
import { KNOWLEDGE } from '../scripts/workspace';
import { canonicalJson } from '../src/canonical-json';
import { differenceHash, sha256Of } from '../src/image-fingerprint';
import { loadKnowledge } from '../src/knowledge-store';
import { filesIn, readText, writeAtomically } from '../src/repository-files';

const knowledge = loadKnowledge(KNOWLEDGE);

test('the checked-in knowledge, images, manifests and documentation agree', () => {
  expect(integrityProblems(knowledge)).toEqual([]);
});

test('no published page carries personal or secret text', () => {
  const found = allPages(knowledge).flatMap((page) =>
    sensitiveKinds(page.text).map((kind) => `${page.path}: ${kind}`)
  );
  expect(found).toEqual([]);
});

test('every game has at least as many studied rivals as the policy asks for', () => {
  const thin = knowledge.taxonomy.games
    .map((game) => ({
      id: game.id,
      rivals: knowledge.competitors.filter(
        (entry) =>
          entry.games.includes(game.id) && entry.observations.length > 0
      ).length,
    }))
    .filter((row) => row.rivals < knowledge.policy.minimumCompetitorsPerGame);
  expect(thin).toEqual([]);
});

test('canonical text is stable when it is read and written again', () => {
  const value = {
    b: [1, 2],
    a: { deep: 'text with "quotes" and ü', none: null },
    long: ['x'.repeat(40), 'y'.repeat(40)],
    empty: [],
  };
  const text = canonicalJson(value);
  expect(canonicalJson(JSON.parse(text))).toBe(text);
  expect(JSON.parse(text)).toEqual(value);
});

test('a list is broken by the columns it fills, where wide letters fill two', () => {
  expect(canonicalJson({ list: ['x'.repeat(60)] })).toContain('": ["x');
  expect(canonicalJson({ list: ['例'.repeat(40)] })).toContain('": [\n');
});

test('a write replaces a file whole, leaves nothing behind and skips equal text', () => {
  const folder = mkdtempSync(join(tmpdir(), 'competitive-'));
  const path = join(folder, 'records', 'one.json');
  expect(writeAtomically(path, 'first')).toBe(true);
  expect(writeAtomically(path, 'first')).toBe(false);
  expect(writeAtomically(path, 'second')).toBe(true);
  expect(readFileSync(path, 'utf8')).toBe('second');
  expect(readdirSync(join(folder, 'records'))).toEqual(['one.json']);
  expect(filesIn(folder)).toEqual([{ path: 'records/one.json', bytes: 6 }]);
  expect(readText(join(folder, 'none'))).toBeNull();
  removeTree(folder, { whenLocked: 'leave' });
});

test('fingerprints recorded for our images can be computed again', async () => {
  const [entry] = knowledge.ours.evidence.filter((item) => item.image !== null);
  const image = entry?.image;
  if (image === null || image === undefined)
    throw new Error('an image of ours');
  const bytes = readFileSync(join(findWorkspaceRoot(KNOWLEDGE), image.path));
  expect(sha256Of(bytes)).toBe(image.sha256);
  expect(await differenceHash(bytes)).toBe(image.dhash ?? '');
});
