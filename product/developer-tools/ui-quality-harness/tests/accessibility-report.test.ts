import { expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import {
  checkedOutCommit,
  readPrepared,
  scenarioInventory,
  storybookDigest,
  verifyCapture,
} from '../scripts/ci-size';
import { generateUiQualityReport } from '../scripts/report-cli';
import { fixtureScore, fixtureShard } from './report-fixture';

test('the report covers the prepared inventory even if assignments and scores agree', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-inventory-'));
  try {
    const home = fixtureScore({ key: 'home', storyId: 'home' });
    const game = fixtureScore({
      key: 'game',
      storyId: 'game',
      globals: { mode: 'host', locale: 'en' },
    });
    const first = fixtureShard('1/2', 1000, home);
    const last = fixtureShard('2/2', 1000, game);
    const keys = [game, home];
    const generate = (expectedInventory: string) =>
      generateUiQualityReport({
        shardsDir: root,
        outDir: join(root, 'report'),
        expectedInventory,
      });
    writeFileSync(join(root, 'shard-1.json'), JSON.stringify(first));
    const path = join(root, 'shard-2.json');
    writeFileSync(path, JSON.stringify(last));
    const valid = scenarioInventory(first, keys);
    expect(generate(valid).totalScreens).toBe(2);
    expect(
      scenarioInventory(first, [
        home,
        { ...game, globals: { locale: 'en', mode: 'host' } },
      ])
    ).toEqual(valid);
    for (const change of [
      { storyId: 'other' },
      { width: 1200 },
      { height: 920 },
      { globals: { mode: 'guest', locale: 'en' } },
    ]) {
      expect(() =>
        generate(scenarioInventory(first, [home, { ...game, ...change }]))
      ).toThrow('prepared scenario inventory');
    }
    for (const invalid of [
      '',
      scenarioInventory(first, [...keys, { ...game, key: 'omitted' }]),
      scenarioInventory(first, [home, { ...game, key: 'replacement' }]),
      scenarioInventory({ ...first, revision: 'older' }, keys),
    ])
      expect(() => generate(invalid)).toThrow('prepared scenario inventory');
    expect(() => scenarioInventory(first, [...keys, ...keys])).toThrow();
    for (const change of [{ revision: 'other' }, { modelId: 'other' }]) {
      writeFileSync(path, JSON.stringify({ ...last, ...change }));
      expect(() => generate(valid)).toThrow('Mismatched UI model');
    }
  } finally {
    removeTree(root);
  }
});

test('the report names a screen that could not be captured', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-uncaptured-'));
  try {
    const home = fixtureScore({ key: 'home', storyId: 'home' });
    const lost = fixtureScore({ key: 'game', storyId: 'game' });
    const shard = {
      ...fixtureShard('1/1', 1000, home),
      assignedKeys: ['home', 'game'],
      errors: [{ key: 'game', message: 'Two matches\nlong page dump' }],
    };
    writeFileSync(join(root, 'shard-1.json'), JSON.stringify(shard));
    expect(() =>
      generateUiQualityReport({
        shardsDir: root,
        outDir: join(root, 'report'),
        expectedInventory: scenarioInventory(shard, [home, lost]),
      })
    ).toThrow(/scenario inventory\ngame was not captured: Two matches$/);
  } finally {
    removeTree(root);
  }
});

test('a failed audit blocks a report after preserving its findings', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-audit-'));
  try {
    const outDir = join(root, 'reports');
    const file = join(root, 'shard-1.json');
    const clean = fixtureShard('1/1', 1000, fixtureScore({ score: 0.9 }));
    const expectedInventory = scenarioInventory(clean, clean.results);
    const generate = () =>
      generateUiQualityReport({ shardsDir: root, outDir, expectedInventory });
    writeFileSync(file, JSON.stringify(clean));
    expect(generate().passingScreens).toBe(1);
    const failed = fixtureScore({
      score: 0.95,
      violations: [
        {
          category: 'a11y',
          rule: 'dialog-name',
          target: 'dialog',
          detail: 'Missing accessible name',
        },
      ],
    });
    writeFileSync(file, JSON.stringify({ ...clean, results: [failed] }));
    expect(generate).toThrow('dialog-name');
    expect(existsSync(join(outDir, 'baseline.json'))).toBe(false);
    expect(readFileSync(join(outDir, 'report.md'), 'utf8')).toContain(
      'dialog-name'
    );
  } finally {
    removeTree(root);
  }
});

test('a failed command removes the stale output baseline while preserving a separate input', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-inventory-cli-'));
  try {
    const clean = fixtureShard('1/1', 1000, fixtureScore({ score: 0.9 }));
    writeFileSync(join(root, 'shard-1.json'), JSON.stringify(clean));
    const valid = scenarioInventory(clean, clean.results);
    const generate = (expectedInventory: string) =>
      generateUiQualityReport({
        shardsDir: root,
        outDir: join(root, 'report'),
        expectedInventory,
      });
    expect(generate(valid).totalScreens).toBe(1);
    const baseline = join(root, 'report', 'baseline.json');
    expect(existsSync(baseline)).toBe(true);
    const before = readFileSync(baseline, 'utf8');
    expect(() =>
      generateUiQualityReport({
        shardsDir: root,
        outDir: join(root, 'report'),
        baselinePath: baseline,
        expectedInventory: valid,
      })
    ).toThrow('separate baseline');
    expect(readFileSync(baseline, 'utf8')).toBe(before);
    const cli = Bun.spawnSync([
      process.execPath,
      join(import.meta.dir, '../scripts/report-cli.ts'),
      '--shards-dir',
      root,
      '--out-dir',
      join(root, 'report'),
    ]);
    expect(cli.exitCode).not.toBe(0);
    expect(cli.stderr.toString()).toContain('prepared scenario inventory');
    expect(existsSync(baseline)).toBe(false);
    expect(generate(valid).totalScreens).toBe(1);
    expect(() => generate('')).toThrow('prepared scenario inventory');
    expect(existsSync(baseline)).toBe(false);
  } finally {
    removeTree(root);
  }
});

test('a present baseline must be complete, finite and produced by the same model', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-baseline-'));
  try {
    const outDir = join(root, 'report');
    const baselinePath = join(root, 'prior.json');
    const clean = fixtureShard('1/1', 1000, fixtureScore({ score: 0.9 }));
    writeFileSync(join(root, 'shard-1.json'), JSON.stringify(clean));
    const expectedInventory = scenarioInventory(clean, clean.results);
    const generate = () =>
      generateUiQualityReport({
        shardsDir: root,
        outDir,
        expectedInventory,
        baselinePath,
      });
    expect(generate().totalScreens).toBe(1);
    const output = join(outDir, 'baseline.json');
    const valid = readFileSync(output, 'utf8');
    writeFileSync(baselinePath, valid);
    expect(generate().results[0]?.delta).toBe(0);
    for (const invalid of [
      '{}',
      valid.replace(clean.modelId, 'other'),
      valid.replace(clean.revision, 'other'),
      valid.replace('"score": 0.9', '"score": 1e400'),
      valid.replace('"score": 0.9', '"score": 1.1'),
      valid.replace('"scores": {', '"scores": {"bad":null,'),
      valid.replace(
        '"defectCalibration": {',
        '"defectCalibration": {"extra":{"scale":-1,"median":1},'
      ),
    ]) {
      expect(invalid).not.toBe(valid);
      writeFileSync(baselinePath, invalid);
      expect(generate).toThrow();
      expect(existsSync(output)).toBe(false);
    }
  } finally {
    removeTree(root);
  }
});

test('reports cannot retag or mix captures across preparations or commits', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-prepared-'));
  try {
    const outDir = join(root, 'report');
    const first = fixtureShard('1/2', 1000, fixtureScore({ key: 'one' }));
    const last = fixtureShard('2/2', 1000, fixtureScore({ key: 'two' }));
    const results = [...first.results, ...last.results];
    const expectedInventory = scenarioInventory(first, results);
    const generate = (sha = first.commit, inventory = expectedInventory) =>
      generateUiQualityReport({
        shardsDir: root,
        outDir,
        sha,
        expectedInventory: inventory,
        summaryFile: join(root, 'summary.md'),
        prCommentOut: join(root, 'comment.md'),
      });
    writeFileSync(join(root, 'shard-1.json'), JSON.stringify(first));
    const path = join(root, 'shard-2.json');
    writeFileSync(path, JSON.stringify(last));
    expect(generate().totalScreens).toBe(2);
    expect(readFileSync(join(outDir, 'baseline.json'), 'utf8')).toContain(
      first.commit
    );
    expect(() => generate('d'.repeat(40))).toThrow('requested build');
    expect(existsSync(join(outDir, 'baseline.json'))).toBe(false);
    const summary = join(root, 'summary.md');
    const comment = join(root, 'comment.md');
    writeFileSync(summary, 'prior');
    writeFileSync(comment, 'prior');
    const manifestDigest = 'c'.repeat(64);
    const later = scenarioInventory({ ...first, manifestDigest }, results);
    expect(() => generate(first.commit, later)).toThrow(
      'prepared scenario inventory'
    );
    expect(readFileSync(summary, 'utf8')).toBe('prior');
    expect(readFileSync(comment, 'utf8')).toBe('prior');
    for (const diff of [{ manifestDigest }, { commit: 'a'.repeat(39) + 'f' }]) {
      writeFileSync(path, JSON.stringify({ ...last, ...diff }));
      expect(() => generate()).toThrow('requested build');
    }
    for (const diff of [
      { manifestDigest: null },
      { manifestDigest: 'abc' },
      { commit: undefined },
      { commit: 'x'.repeat(40) },
    ]) {
      writeFileSync(path, JSON.stringify({ ...last, ...diff }));
      expect(() => generate()).toThrow(TypeError);
    }
  } finally {
    removeTree(root);
  }
});

test('preparation binds checkout, Storybook contents and the complete prompt manifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ui-bundle-'));
  const root = join(dir, 'storybook');
  const manifest = join(dir, 'manifest.json');
  try {
    mkdirSync(root);
    writeFileSync(join(root, 'index.json'), '{}');
    const frame = join(root, 'iframe.html');
    writeFileSync(frame, 'before');
    const inputs = {
      commit: checkedOutCommit(),
      bundleDigest: storybookDigest(root),
      preparationId: 'b'.repeat(64),
      modelId: 'ui',
      revision: 'revision',
      generatedAt: '2026-01-01T00:00:00Z',
      scope: 'all',
      scenarios: [],
      defectBank: { globalPoorEmbedding: 'test', tagEmbeddings: {} },
    };
    writeFileSync(manifest, JSON.stringify(inputs));
    const first = readPrepared(manifest);
    verifyCapture(first, root);
    writeFileSync(
      manifest,
      JSON.stringify({ ...inputs, preparationId: 'c'.repeat(64) })
    );
    expect(readPrepared(manifest).manifestDigest).not.toBe(
      first.manifestDigest
    );
    writeFileSync(
      manifest,
      JSON.stringify({
        ...inputs,
        defectBank: { ...inputs.defectBank, globalPoorEmbedding: 'modified' },
      })
    );
    expect(readPrepared(manifest).manifestDigest).not.toBe(
      first.manifestDigest
    );
    expect(() =>
      verifyCapture({ ...first, commit: '0'.repeat(40) }, root)
    ).toThrow('inputs changed');
    writeFileSync(frame, 'update');
    expect(() => verifyCapture(first, root)).toThrow('inputs changed');
  } finally {
    removeTree(dir);
  }
});
