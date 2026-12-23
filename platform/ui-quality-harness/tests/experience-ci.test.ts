import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unverified } from '@platform/experience-coverage-harness/experience-plan';
import { removeTree } from '@platform/fs-server/remove-tree';
import sharp from 'sharp';
import { scenarioInventory } from '../scripts/ci-size';
import { experiencePlan, experienceRun } from '../scripts/experience-ci';
import { generateUiQualityReport } from '../scripts/report-cli';
import { fixtureScore, fixtureShard } from './report-fixture';

test('automatic UI events require smoke or a reproducible seeded sweep', () => {
  const run = (event: string, seed?: string) =>
    experienceRun({
      GITHUB_WORKFLOW: 'UI Quality',
      GITHUB_EVENT_NAME: event,
      GITHUB_RUN_NUMBER: seed,
    });
  for (const event of ['pull_request', 'merge_group'])
    expect(run(event)).toEqual({ policy: 'smoke', seed: 0 });
  expect(run('schedule', '512')).toEqual({ policy: 'sweep', seed: 512 });
  for (const seed of [undefined, '0', '-1', '1.5'])
    expect(() => run('schedule', seed)).toThrow();
  expect(() => run('unknown')).toThrow();
  expect(run('workflow_dispatch')).toBeUndefined();
  expect(experienceRun({})).toBeUndefined();
});

function writeCatalog(source: string) {
  const index = join(source, 'index.json');
  const entries = Object.fromEntries(
    ['one', 'two'].map((id) => [
      id,
      {
        id,
        title: 'Screens/Home',
        name: id,
        type: 'story',
        subtype: 'story',
        importPath: './home.stories.tsx',
        exportName: id,
        tags: ['viewport-desktop'],
      },
    ])
  );
  writeFileSync(index, JSON.stringify({ v: 5, entries }));
  return index;
}

function fixtureRows(
  source: string,
  selected: ReturnType<typeof experiencePlan>['selected']
) {
  return Promise.all(
    selected.map(async (state) => {
      const png = await sharp({
        create: {
          width: state.width,
          height: state.height,
          channels: 3,
          background: 'blue',
        },
      })
        .png()
        .toBuffer();
      const image = Bun.SHA256.hash(png, 'hex');
      writeFileSync(join(source, 'images', image + '.png'), png);
      return {
        ...unverified(state),
        status: 'pass',
        reason: 'ok',
        image,
        metrics: {
          readyMs: 12,
          ink: 0.2,
          modalSurfaces: 0,
          domElements: 16,
          tabPresses: 3,
          keyboardCandidates: 2,
          focusedStops: 1,
          dialogChecks: 0,
          resizeWidth: state.width === 1024 ? 1440 : 1024,
          resizeOverflowPx: 0,
          restoredOverflowPx: 0,
          textScale: 2,
          textOverflowPx: 0,
          reducedMotionTargets: 0,
        },
      };
    })
  );
}

async function fixture(root: string) {
  const score = fixtureShard('1/1', 1000, fixtureScore());
  writeFileSync(join(root, 'shard-1.json'), JSON.stringify(score));
  const source = join(root, 'experience-coverage');
  mkdirSync(join(source, 'images'), { recursive: true });
  const index = writeCatalog(source);
  const experience = { policy: 'smoke', seed: 0 } as const;
  const { selected, all } = experiencePlan(experience, index);
  const bundle = 'a'.repeat(64);
  const expectedInventory = scenarioInventory(score, score.results, {
    ...experience,
    bundle,
    rows: selected,
    all,
  });
  const rows = await fixtureRows(source, selected);
  const file = join(source, 'images', String(rows[0]?.image) + '.png');
  const outDir = join(root, 'report');
  function publish(
    patch: Record<string, unknown> = {},
    inventory = expectedInventory
  ) {
    writeFileSync(
      join(source, 'report.json'),
      JSON.stringify({
        schema: 1,
        generatedAt: '2026-01-01T00:00:00Z',
        revision: score.commit,
        policy: 'smoke',
        coverage: {
          seed: 0,
          combinations: all.length,
          selected: rows.length,
          stories: 2,
          bundle,
          gaps: [],
        },
        rows,
        routes: [],
        games: [],
        history: [],
        exclusions: [],
        ...patch,
      })
    );
    generateUiQualityReport({
      shardsDir: root,
      outDir,
      experience,
      expectedInventory: inventory,
    });
  }
  return { publish, rows, file, outDir, score };
}

test('a passing label cannot override failing or incomplete probe measurements', async () => {
  const root = mkdtempSync(join(tmpdir(), 'experience-ci-'));
  try {
    const { publish, rows } = await fixture(root);
    publish();
    for (const change of [
      { domElements: 5001 },
      { tabPresses: 1 },
      { focusedStops: undefined },
      { focusedStops: 0 },
      { keyboardCandidates: undefined },
      { dialogChecks: 2, focusedStops: 1 },
      { dialogChecks: 1 },
      { reducedMotionTargets: 1 },
      { resizeOverflowPx: 12 },
      { restoredOverflowPx: undefined },
      { textOverflowPx: 10 },
      { changedPixels: 1 },
    ])
      expect(() =>
        publish({
          rows: rows.map((row) => ({
            ...row,
            metrics: { ...row.metrics, ...change },
          })),
        })
      ).toThrow();
  } finally {
    removeTree(root);
  }
});

test('the UI report rejects missing, stale, reclassified or tampered experience evidence', async () => {
  const root = mkdtempSync(join(tmpdir(), 'experience-ci-'));
  try {
    const { publish, rows, file, outDir, score } = await fixture(root);
    publish();
    const report = join(outDir, 'experience-coverage', 'report.json');
    expect(readFileSync(report, 'utf8')).toContain('"status":"unverified"');
    expect(() => publish({}, scenarioInventory(score, score.results))).toThrow(
      'prepared scenario inventory'
    );
    for (const change of [
      { coverage: undefined },
      { revision: 'old' },
      { policy: 'sweep' },
      { rows: rows.slice(1) },
      { rows: [...rows, ...rows] },
    ])
      expect(() => publish(change)).toThrow();
    for (const patch of [
      { width: 1 },
      { image: undefined },
      { metrics: {} },
      { metrics: { readyMs: 1, ink: 0.1 } },
      {
        findings: [
          {
            category: 'fixture-warning',
            rule: 'control-obscured',
            target: 'button',
            detail: 'covered',
          },
        ],
      },
      { status: 'fail' },
      { status: 'infrastructure' },
      { status: 'unverified' },
      { status: 'not-applicable' },
      {
        findings: [
          {
            category: 'layout',
            rule: 'overflow',
            target: 'button',
            detail: 'out of bounds',
          },
        ],
      },
    ])
      expect(() =>
        publish({ rows: rows.map((row) => ({ ...row, ...patch })) })
      ).toThrow();
    expect(readFileSync(report, 'utf8')).toContain('out of bounds');
    writeFileSync(file, 'other');
    expect(() => publish()).toThrow('Invalid experience image');
  } finally {
    removeTree(root);
  }
});
