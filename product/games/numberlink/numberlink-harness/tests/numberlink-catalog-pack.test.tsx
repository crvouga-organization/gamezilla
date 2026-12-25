import { expect, test } from 'bun:test';
import { executionDigest } from '@platform/deterministic-scenario-shared/outcome';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { packProgressOnDevice } from '@product/game-puzzle-harness/content-game-reads';
import {
  contentDeviceOffline,
  reopenContentDevice,
} from '@product/game-puzzle-harness/offline-actions';
import { titleText } from '@product/game-puzzle-harness/title-text';
import {
  NUMBERLINK_CATALOG_TARGET,
  openNewPack,
  playShippedPuzzle,
  reopenDaily,
  retryDaily,
  solveDaily,
  syncShippedPack,
} from '../src/numberlink-catalog';

const BOB = 'bob:phone';
const PACK = 'First threads';

test('a fresh pack offers no addable puzzles before anyone publishes one', async () => {
  await using run = await NUMBERLINK_CATALOG_TARGET.open(
    exampleSetup('numberlink-new-pack')
  );
  await run.apply(openNewPack);
  expect(await run.read((s) => s.notices.get('pack-candidates'))).toBe('0');
});

test('an offline guest checks a blocked path without changing progress, solves and gets the next puzzle', async () => {
  await using run = await NUMBERLINK_CATALOG_TARGET.open(
    exampleSetup('numberlink-catalog')
  );
  await run.apply(syncShippedPack);
  await run.apply(contentDeviceOffline, BOB);
  await run.apply(playShippedPuzzle);
  const progress = await run.read((s) => packProgressOnDevice(s, BOB, PACK));
  expect(progress?.total).toBe(32);
  expect(progress?.completedCount).toBe(1);
  expect(
    progress?.items.find(
      (entry) => titleText(entry.title) === 'First threads 9'
    )?.status
  ).toBe('completed');
  expect(titleText(progress?.next?.title)).toBe('First threads 1');
});

test('Numberlink daily paths can be reviewed by keyboard from a solved attempt after reopening offline', async () => {
  await using run = await NUMBERLINK_CATALOG_TARGET.open(
    exampleSetup('numberlink-daily-review')
  );
  await run.apply(syncShippedPack);
  await run.apply(contentDeviceOffline, BOB);
  await run.apply(solveDaily);
  await run.apply(reopenContentDevice, BOB);
  await run.apply(reopenDaily);
  await run.apply(retryDaily);
  const result = await run.finish();
  expect(result.failure).toBeNull();
  const replay = await replayScenario(
    NUMBERLINK_CATALOG_TARGET,
    result.scenario,
    null
  );
  expect(replay.failure).toBeNull();
  expect(executionDigest(replay)).toBe(executionDigest(result));
});
