import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { specKeyPath } from '@platform/conformance-server/spec-locations';
import { flagship } from '@product/experience-harness/catalog';
import {
  type Feedback,
  type Library,
  manifest,
} from '@product/experience-harness/contracts';
import { Director } from '@product/walkthrough-harness/director';
import { noteTarget } from '../../scripts/walkthroughs/library';
import { plans } from '../../scripts/walkthroughs/plans';
import { coverage } from '../../scripts/walkthroughs/spec-coverage';

const REPO_ROOT = resolve(import.meta.dir, '../../../..');
const version = {
  date: '2026-01-01',
  commit: '0'.repeat(40),
  revision: '000000000000',
  changed: [],
};
const step = {
  id: 'list',
  chapter: 'Friends',
  expected: 'An empty list',
  action: 'Open friends',
  active: ['A'],
  start: 2,
  end: 4,
  checks: [],
  passed: false,
};
const shot = {
  scenario: flagship.id,
  step: step.id,
  actor: 'A',
  at: 3,
  image: 'list-A.jpg',
  thumb: 'list-A-sm.jpg',
  route: '/profile/friends',
  expected: step.expected,
  observed: 'A friend',
  checks: [],
};
const m = manifest.parse({
  schema: 1,
  scenario: flagship,
  version,
  run: 'example',
  started: '2026-01-01',
  duration: 4,
  status: 'failed',
  timeline: [{ ...step, shots: [shot] }],
  media: [],
  diagnostics: [],
  traces: [],
});
const lib: Library = {
  schema: 1,
  version,
  runs: [m],
  feedback: [],
  coverage: [],
  problems: [],
};
const note: Feedback = {
  schema: 1,
  run: m.run,
  scenario: m.scenario.id,
  step: step.id,
  actor: 'A',
  version: version.revision,
  at: 3,
  image: shot.image,
  expected: step.expected,
  observed: shot.observed,
  status: 'changes requested',
  date: m.started,
};
test('simultaneous actor failures retain separate checks and diagnostics', async () => {
  const run = manifest.parse({ ...m, timeline: [] });
  const director = new Director(
    run,
    '',
    { web: '', api: '', billing: '', idp: { google: '', apple: '' } },
    { pace: 0, saveResult: () => undefined }
  );
  await expect(
    director.step(['join', 'Spaces', 'AB'], 'Join', 'Both enter', () =>
      director.together('AB', (p) => p.see('space-leave'))
    )
  ).rejects.toThrow('Unknown actor A');
  expect(run.diagnostics.map((d) => [d.actor, d.step])).toEqual([
    ['A', 'join'],
    ['B', 'join'],
  ]);
  expect(director.current.checks.map((c) => [c.actor, c.passed])).toEqual([
    ['A', false],
    ['B', false],
  ]);
});
test('review observations address one execution, step, actor and capture', () => {
  expect(noteTarget(lib, note).note).toEqual(note);
  for (const delta of [
    { run: 'foreign' },
    { version: 'another revision' },
    { scenario: 'other' },
    { step: 'missing' },
    { at: 1 },
    { at: 5 },
    { actor: 'C' },
    { image: 'other.jpg' },
    { expected: 'unrelated' },
  ]) {
    expect(() => noteTarget(lib, { ...note, ...delta })).toThrow();
  }
});
test('review decisions stay separate from automated outcomes and expire per run', () => {
  const rows = coverage([flagship], [m], version, [
    note,
    { ...note, status: 'comment' },
  ]);
  expect(rows[0]).toMatchObject({
    status: 'failed',
    review: 'changes requested',
    run: 'example',
  });
  const newer = { ...m, status: 'verified' as const, run: 'next' };
  expect(coverage([flagship], [newer, m], version, [note])[0]).toMatchObject({
    review: 'unreviewed',
    status: 'verified',
  });
  expect(
    coverage([flagship], [newer], {
      ...version,
      revision: 'new',
      changed: ['product/friends/friends-client/src/view.tsx'],
    })[0]?.status
  ).toBe('stale');
});
test('every recorded journey maps to product feature files', () => {
  const rows = coverage(
    plans.map((p) => p.spec),
    [],
    version
  );
  const sources = new Set(rows.map((row) => row.source));
  for (const { spec } of plans) {
    expect(spec.sources.length).toBeGreaterThan(0);
    for (const file of spec.sources)
      expect(sources.has(specKeyPath(REPO_ROOT, `${file}.feature`)), file).toBe(
        true
      );
  }
});

test('recording file names are confined to an individual run', () => {
  for (const file of [
    '../elsewhere.jpg',
    'remote://picture.jpg',
    '/tmp/other.jpg',
    'trace.zip',
  ]) {
    expect(manifest.safeParse({ ...m, contact: file }).success).toBe(false);
    expect(
      manifest.safeParse({
        ...m,
        timeline: [{ ...step, shots: [{ ...shot, thumb: file }] }],
      }).success
    ).toBe(false);
  }
});
