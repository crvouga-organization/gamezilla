import { afterEach, describe, expect, test } from 'bun:test';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  type ReconcilerDeps,
  reconcileSounds,
} from '@product/sounds-catalog-server/reconciler';
import {
  buildCatalogYaml,
  cleanupTempDirs,
  makeFakeProcessor,
  makeFakeProvider,
  makeTempRoot,
  seedLocalMasters,
} from './reconciler-fixtures';

const tempDirs: string[] = [];

afterEach(async () => {
  await cleanupTempDirs(tempDirs);
});

async function runBadYamlChecks(): Promise<void> {
  const rootDir = await makeTempRoot(tempDirs);
  const stats = { searches: 0, downloads: 0 };
  const provider = makeFakeProvider({ candidates: [], stats });
  const badSamples = [
    'sounds:\n  tabletop.a:\n    preset: control\n    description: wood tap one\n  tabletop.a:\n    preset: control\n    description: wood tap dup\nevents: {}\n',
    'sounds:\n  tabletop.a:\n    preset: control\n    description: wood tap one\n    bogusKey: 1\nevents: {}\n',
    'sounds:\n  tabletop.a: !!js/function foo\nevents: {}\n',
    'sounds:\n  tabletop.a: &anchor\n    preset: control\n    description: wood tap one\n  tabletop.b: *anchor\nevents: {}\n',
  ];
  for (const yaml of badSamples) {
    await writeFile(path.join(rootDir, 'sounds.yaml'), yaml, 'utf8');
    const res = await reconcileSounds({
      mode: 'warm',
      deps: { rootDir, sfxMint: provider, checkGitTracked: false },
    });
    expect(res.ok).toBe(false);
    expect(res.issues[0]?.path).toMatch(/:\d+:\d+$/);
    expect(res.summary.providerRequests).toBe(0);
  }
  expect(stats).toEqual({ searches: 0, downloads: 0 });
}

async function runOmittedAndSilentChecks(): Promise<void> {
  const rootDir = await makeTempRoot(tempDirs);
  const missingYaml = buildCatalogYaml({
    sounds: {},
    omitEvent: 'game.capture',
  });
  await writeFile(path.join(rootDir, 'sounds.yaml'), missingYaml, 'utf8');
  const missing = await reconcileSounds({
    mode: 'check',
    deps: { rootDir, checkGitTracked: false },
  });
  expect(missing.ok).toBe(false);
  expect(
    missing.issues.some(
      (i) => i.code === 'MISSING_EVENT' && i.reason.includes('game.capture')
    )
  ).toBe(true);

  await writeFile(
    path.join(rootDir, 'sounds.yaml'),
    buildCatalogYaml({ sounds: {} }),
    'utf8'
  );
  const deps: ReconcilerDeps = { rootDir, checkGitTracked: false };
  expect((await reconcileSounds({ mode: 'warm', deps })).ok).toBe(true);
  expect((await reconcileSounds({ mode: 'check', deps })).ok).toBe(true);
}

async function runLocalMultiTakeIdempotency(): Promise<void> {
  const rootDir = await makeTempRoot(tempDirs);
  await seedLocalMasters(rootDir, 4, 'oak');
  const yaml = buildCatalogYaml({
    sounds: {
      'tabletop.oak.place': {
        preset: 'contact',
        description: 'warm oak wood piece place on board',
        variants: 4,
        gainDb: -1,
      },
      'tabletop.resin.place': {
        preset: 'contact',
        description: 'oak wood resin tile place',
        variants: 1,
      },
    },
    eventOverrides: {
      'game.move': 'tabletop.oak.place',
      'game.place': 'tabletop.oak.place',
      'game.card-play': 'tabletop.oak.place',
      'game.capture': 'tabletop.resin.place',
    },
    lightOverrides: { 'game.move': 'tabletop.resin.place' },
  });
  await writeFile(path.join(rootDir, 'sounds.yaml'), yaml, 'utf8');
  const processed: string[] = [];
  const stats = { searches: 0, downloads: 0 };
  const deps: ReconcilerDeps = {
    rootDir,
    sfxMint: makeFakeProvider({ candidates: [], stats }),
    processMaster: makeFakeProcessor(processed),
    checkGitTracked: false,
  };
  const warm1 = await reconcileSounds({ mode: 'warm', deps });
  expect(warm1.ok).toBe(true);
  expect(warm1.summary.localMatches).toBe(5);
  expect(warm1.summary.providerRequests).toBe(0);
  expect(warm1.summary.sharedBindings).toBeGreaterThanOrEqual(1);
  const client = await readFile(
    path.join(rootDir, 'src', 'sounds.generated.ts'),
    'utf8'
  );
  expect(client).toContain("'game.move': 'tabletop.oak.place'");
  expect(client).toContain("'game.move': 'tabletop.resin.place'");
  processed.length = 0;
  const warm2 = await reconcileSounds({ mode: 'warm', deps });
  expect(warm2.ok).toBe(true);
  expect(warm2.wroteFiles).toEqual([]);
  expect(processed).toEqual([]);
  expect((await reconcileSounds({ mode: 'check', deps })).ok).toBe(true);
}

async function runCheckFailureCases(): Promise<void> {
  const rootDir = await makeTempRoot(tempDirs);
  await seedLocalMasters(rootDir, 2, 'oak');
  const yaml = buildCatalogYaml({
    sounds: {
      'tabletop.oak.place': {
        preset: 'contact',
        description: 'oak wood place',
        variants: 2,
      },
    },
    eventOverrides: { 'game.move': 'tabletop.oak.place' },
  });
  await writeFile(path.join(rootDir, 'sounds.yaml'), yaml, 'utf8');
  const baseDeps: ReconcilerDeps = {
    rootDir,
    processMaster: makeFakeProcessor([]),
    checkGitTracked: false,
  };
  expect((await reconcileSounds({ mode: 'warm', deps: baseDeps })).ok).toBe(
    true
  );

  const clientPath = path.join(rootDir, 'src', 'sounds.generated.ts');
  const goodClient = await readFile(clientPath, 'utf8');
  await writeFile(clientPath, `${goodClient}\nexport const x = 1;\n`, 'utf8');
  const stale = await reconcileSounds({ mode: 'check', deps: baseDeps });
  expect(stale.issues.some((i) => i.code === 'STALE_GENERATED_CLIENT')).toBe(
    true
  );
  expect(await readFile(clientPath, 'utf8')).toContain('export const x');
  await writeFile(clientPath, goodClient, 'utf8');

  const orphanPath = path.join(rootDir, 'assets', 'stray.mp3');
  await writeFile(orphanPath, 'stray');
  const orphan = await reconcileSounds({ mode: 'check', deps: baseDeps });
  expect(orphan.issues.some((i) => i.code === 'ORPHAN_AUDIO_FILE')).toBe(true);
  await unlink(orphanPath);

  const untracked = await reconcileSounds({
    mode: 'check',
    deps: { ...baseDeps, trackedPaths: new Set(['licenses/kenney-cc0.json']) },
  });
  expect(untracked.issues.some((i) => i.code === 'UNTRACKED_ASSET')).toBe(true);

  const srcPath = path.join(rootDir, 'sources', 'kenney-cc0', 'oak-1.wav');
  await writeFile(srcPath, 'corrupted-bytes');
  const corrupt = await reconcileSounds({ mode: 'check', deps: baseDeps });
  expect(
    corrupt.issues.some((i) => i.code === 'CORRUPT_SOURCE' && i.slot === 1)
  ).toBe(true);
}

describe('sound reconciler validation and offline checks', () => {
  test('rejects duplicate key, unknown property, YAML tag, and alias with zero calls', async () => {
    await runBadYamlChecks();
  });

  test('rejects omitted required event while accepting explicit null silence', async () => {
    await runOmittedAndSilentChecks();
  });

  test('binds 4 local takes, shares families, applies themes, and stays idempotent', async () => {
    await runLocalMultiTakeIdempotency();
  });

  test('fails check without editing on stale client, orphan audio, untracked, or corrupt source', async () => {
    await runCheckFailureCases();
  });
});
