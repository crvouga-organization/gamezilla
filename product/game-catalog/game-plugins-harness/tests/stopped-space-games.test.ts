import { expect, test } from 'bun:test';
import { readUtf8 } from '@platform/object-store-shared/helpers';
import sql from '@platform/sql-shared/sql';
import {
  exportDetailCategories,
  parseExportDetail,
} from '@product/account-privacy-harness/export-detail';
import {
  confirmDeletion,
  requestExport,
} from '@product/account-privacy-harness/privacy-actions';
import {
  completeExport,
  privacyTimePasses,
} from '@product/account-privacy-harness/retention-jobs';
import { openSpaceMode } from '@product/game-session-harness/game-navigation';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  returnToLobby,
  startSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { openSpaceShare } from '@product/spaces-harness/space-removal-actions';
import { Handles } from '@product/test-ids-shared/handles';
import { restartApp, spawnActor } from '@product/test-world-harness/actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { deviceMemberIdOf } from '@product/test-world-harness/identity';
import { openConformanceHarness } from './conformance-world';

const DAY_MS = 86_400_000;

const startAgainstBot = scenarioAction({
  name: 'startAgainstBot',
  act: async (s) => (await actorUi(s, 'bob')).get('game-session-start').tap(),
});

/** A space stays on the device until its invitation is opened. */
const shareSpace = scenarioAction({
  name: 'shareSpace',
  act: async (s) => {
    await Promise.resolve(openSpaceShare.act(s, 'bob'));
    const ui = await actorUi(s, 'bob');
    await ui.get(Handles.spaceShareClose).tap();
    await ui.get(Handles.spaceShareClose).expect.hidden();
  },
});

async function spaceStoppedAfterOneGame() {
  const s = await openConformanceHarness();
  await s.apply(spawnActor, 'bob');
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(startSpace, 'bob');
  await s.apply(shareSpace);
  await s.until(
    ({ harness }) =>
      harness.roomNode.listTopics().find((name) => name.startsWith('space:')) ??
      null,
    { pred: (name) => name !== null }
  );
  await s.apply(openSpaceMode, 'bob', 'vs-bot', 'chess');
  await s.apply(startAgainstBot);
  await s.until((world) => gameSessionView(world, 'bob'), {
    pred: (view) => view.current?.status === 'active',
  });
  await s.apply(operateGameSession, 'bob', { operation: 'resign' });
  await s.apply(stopSpace, 'bob');
  await s.apply(returnToLobby, 'bob');
  const topic = await s.read(({ harness }) =>
    harness.roomNode.listTopics().find((name) => name.startsWith('space:'))
  );
  if (topic === undefined) throw new Error('The space has no room');
  return { s, topic, kept: `rooms/${topic.replace(':', '/')}.json` };
}

test('a stopped space empties its room, and an export still has its games', async () => {
  const { s, topic, kept } = await spaceStoppedAfterOneGame();
  await using world = s;
  const file = await world.until(
    ({ harness }) => readUtf8(harness.server.blob, kept),
    { pred: (text) => text !== null }
  );
  expect(file).toContain('chess');
  const room = await world.read(({ harness }) =>
    harness.roomNode.exportTopic(topic)
  );
  expect(room?.entries ?? []).toEqual([]);
  await world.apply(requestExport, 'bob');
  await world.apply(completeExport, 'bob');
  const account = await world.read((w) => deviceMemberIdOf(w, 'bob'));
  const [row] = await world.read(({ harness }) =>
    harness.serverSql.sqlClient.query(sql<{ export_detail: string | null }>`
      SELECT export_detail FROM profile_account_privacy
      WHERE owner_id = ${String(account)} AND export_status = ${'Ready'}
    `)
  );
  const detail = row?.export_detail ?? null;
  const categories = exportDetailCategories(parseExportDetail(detail));
  expect(categories['game history and preferences']).toMatchObject({
    gameSessions: [{ mode: 'vs-bot', status: 'completed' }],
  });
}, 120_000);

test('deleting an account takes its name out of the games of stopped spaces', async () => {
  const { s, kept } = await spaceStoppedAfterOneGame();
  await using world = s;
  const account = String(await world.read((w) => deviceMemberIdOf(w, 'bob')));
  const keptFile = ({ harness }: ProductHarness) =>
    readUtf8(harness.server.blob, kept);
  expect(
    await world.until(keptFile, { pred: (text) => text !== null })
  ).toContain(account);
  await world.apply(confirmDeletion, 'bob');
  await world.apply(privacyTimePasses, 31 * DAY_MS);
  const left = await world.read(keptFile);
  expect(left).toContain('former-person:');
  expect(left).not.toContain(account);
}, 120_000);

type ConformanceWorld = Awaited<ReturnType<typeof openConformanceHarness>>;

async function startBotChessInSpace(world: ConformanceWorld): Promise<void> {
  await world.apply(startSpace, 'bob');
  await world.apply(openSpaceMode, 'bob', 'vs-bot', 'chess');
  await world.apply(startAgainstBot);
  await world.until((w) => gameSessionView(w, 'bob'), {
    pred: (view) => view.current?.status === 'active',
  });
}

async function expectNoSpaceRooms(world: ConformanceWorld): Promise<void> {
  expect(
    await world.read(({ harness }) =>
      harness.roomNode.listTopics().filter((name) => name.startsWith('space:'))
    )
  ).toEqual([]);
}

async function expectServerSpaceCount(
  world: ConformanceWorld,
  expected: string
): Promise<void> {
  expect(
    await world.read(({ harness }) =>
      harness.serverSql.sqlClient.query<{ readonly n: string }>(
        sql`SELECT count(*)::text AS n FROM spaces`
      )
    )
  ).toEqual([{ n: expected }]);
}

test('a signed-in solo space stays off Postgres, DO rooms, and R2 across restart until shared', async () => {
  await using world = await openConformanceHarness();
  await world.apply(spawnActor, 'bob');
  await world.apply(signInWithGoogle, 'bob');
  await startBotChessInSpace(world);
  await world.apply(restartApp, 'bob');
  await world.until((w) => gameSessionView(w, 'bob'), {
    pred: (view) => view.current?.status === 'active',
  });
  await expectNoSpaceRooms(world);
  await expectServerSpaceCount(world, '0');

  await world.apply(operateGameSession, 'bob', { operation: 'resign' });
  await world.apply(stopSpace, 'bob');
  await world.apply(returnToLobby, 'bob');
  await expectNoSpaceRooms(world);
  await expectServerSpaceCount(world, '0');

  await startBotChessInSpace(world);
  await world.apply(shareSpace);
  const promotedTopic = await world.until(
    ({ harness }) =>
      harness.roomNode.listTopics().find((name) => name.startsWith('space:')) ??
      null,
    { pred: (name) => name !== null }
  );
  expect(promotedTopic).toBeDefined();
  await expectServerSpaceCount(world, '1');
  expect(
    (await world.read((w) => gameSessionView(w, 'bob'))).current?.status
  ).toBe('active');
  await world.apply(operateGameSession, 'bob', { operation: 'resign' });
  await world.apply(stopSpace, 'bob');
  const kept = `rooms/${String(promotedTopic).replace(':', '/')}.json`;
  const file = await world.until(
    ({ harness }) => readUtf8(harness.server.blob, kept),
    { pred: (text) => text !== null }
  );
  expect(file).toContain('chess');
}, 120_000);
