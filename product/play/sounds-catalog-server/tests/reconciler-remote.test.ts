import { afterEach, describe, expect, test } from 'bun:test';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SoundPresetName } from '@platform/sounds-shared/sound-presets';
import { parseLockfile } from '@product/sounds-catalog-server/lockfile';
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

async function writeOakCatalog(args: {
  readonly rootDir: string;
  readonly variants: number;
  readonly gainDb?: number;
  readonly preset?: SoundPresetName;
}): Promise<void> {
  await writeFile(
    path.join(args.rootDir, 'sounds.yaml'),
    buildCatalogYaml({
      sounds: {
        'tabletop.oak.place': {
          preset: args.preset ?? 'contact',
          description: 'oak wood place',
          variants: args.variants,
          ...(args.gainDb === undefined ? {} : { gainDb: args.gainDb }),
        },
      },
      eventOverrides: { 'game.move': 'tabletop.oak.place' },
    }),
    'utf8'
  );
}

async function readOakHashes(rootDir: string): Promise<readonly string[]> {
  const lock = parseLockfile(
    await readFile(path.join(rootDir, 'sounds.lock.json'), 'utf8')
  );
  return (
    lock?.sounds['tabletop.oak.place']?.slots.map((s) => s.finalSha256) ?? []
  );
}

async function runMixedGainAndPresetScenario(): Promise<void> {
  const rootDir = await makeTempRoot(tempDirs);
  await seedLocalMasters(rootDir, 3, 'oak');
  const stats = { searches: 0, downloads: 0 };
  const processed: string[] = [];
  const deps: ReconcilerDeps = {
    rootDir,
    sfxMint: makeFakeProvider({
      candidates: [
        {
          slug: 'oak-remote-4',
          bytes: new TextEncoder().encode('sfxmint-remote-oak-4'),
        },
      ],
      stats,
    }),
    apiKey: 'fake-key',
    processMaster: makeFakeProcessor(processed),
    checkGitTracked: false,
  };

  await writeOakCatalog({ rootDir, variants: 2, gainDb: 0 });
  const w2 = await reconcileSounds({ mode: 'warm', deps });
  expect(w2.ok).toBe(true);
  expect(w2.summary.localMatches).toBe(2);

  await writeOakCatalog({ rootDir, variants: 4, gainDb: 0 });
  const w4 = await reconcileSounds({ mode: 'warm', deps });
  expect(w4.ok).toBe(true);
  expect(w4.summary.reused).toBe(2);
  expect(w4.summary.localMatches).toBe(1);
  expect(w4.summary.remoteDownloads).toBe(1);

  const hashesBefore = await readOakHashes(rootDir);
  processed.length = 0;
  const prevRequests = stats.searches + stats.downloads;
  await writeOakCatalog({ rootDir, variants: 4, gainDb: -3 });
  const wGain = await reconcileSounds({ mode: 'warm', deps });
  expect(wGain.ok).toBe(true);
  expect(processed).toEqual([]);
  expect(stats.searches + stats.downloads).toBe(prevRequests);
  expect(wGain.wroteFiles).toContain(
    'platform/sounds/sounds-shared/src/sounds.generated.ts'
  );

  await writeOakCatalog({
    rootDir,
    variants: 4,
    gainDb: -3,
    preset: 'feedback',
  });
  const wPreset = await reconcileSounds({ mode: 'warm', deps });
  expect(wPreset.ok).toBe(true);
  expect(wPreset.summary.reprocessed).toBe(4);
  expect(stats.searches + stats.downloads).toBe(prevRequests);
  expect(await readOakHashes(rootDir)).not.toEqual(hashesBefore);
}

async function runCheckpointResumeAndReplace(): Promise<void> {
  const rootDir = await makeTempRoot(tempDirs);
  await seedLocalMasters(rootDir, 4, 'oak');
  const remote5 = new TextEncoder().encode('sfxmint-remote-oak-5');
  const remote6 = new TextEncoder().encode('sfxmint-remote-oak-6');
  const stats = { searches: 0, downloads: 0 };
  const deps: ReconcilerDeps = {
    rootDir,
    sfxMint: makeFakeProvider({
      candidates: [
        { slug: 'oak-remote-5', bytes: remote5 },
        { slug: 'oak-remote-6', bytes: remote6 },
      ],
      stats,
    }),
    apiKey: 'fake-key',
    processMaster: makeFakeProcessor([]),
    checkGitTracked: false,
  };

  await writeOakCatalog({ rootDir, variants: 4 });
  expect((await reconcileSounds({ mode: 'warm', deps })).ok).toBe(true);
  const hashes4 = await readOakHashes(rootDir);

  await writeOakCatalog({ rootDir, variants: 5 });
  const interrupted = await reconcileSounds({
    mode: 'warm',
    deps: {
      ...deps,
      sfxMint: makeFakeProvider({
        candidates: [{ slug: 'oak-remote-5', bytes: remote5 }],
        failOnDownloadCall: 1,
        stats: { searches: 0, downloads: 0 },
      }),
    },
  });
  expect(interrupted.ok).toBe(false);
  expect(interrupted.summary.reused).toBe(4);
  expect(interrupted.summary.unresolvedSlots).toBe(1);

  const resumed = await reconcileSounds({ mode: 'warm', deps });
  expect(resumed.ok).toBe(true);
  expect(resumed.summary.reused).toBe(4);
  expect(resumed.summary.remoteDownloads).toBe(1);
  expect<readonly string[]>((await readOakHashes(rootDir)).slice(0, 4)).toEqual(
    hashes4
  );

  const replaced = await reconcileSounds({
    mode: 'warm',
    scope: { replace: { cue: 'tabletop.oak.place', slot: 5 } },
    deps,
  });
  expect(replaced.ok).toBe(true);
  const lock = parseLockfile(
    await readFile(path.join(rootDir, 'sounds.lock.json'), 'utf8')
  );
  const slots = lock?.sounds['tabletop.oak.place']?.slots ?? [];
  expect<readonly string[]>(
    slots.slice(0, 4).map((s) => s.finalSha256)
  ).toEqual(hashes4);
  expect(slots[4]?.providerId).toBe('sfxmint:oak-remote-6');
}

describe('sound reconciler remote acquisition and durability', () => {
  test('handles mixed locked/local/remote warm, gain-only zero-rewrite, and preset reprocess', async () => {
    await runMixedGainAndPresetScenario();
  });

  test('preserves slots 1-4 on 5th variant, checkpoints on interruption, resumes, and replaces', async () => {
    await runCheckpointResumeAndReplace();
  });
});
