import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { openGameSessions } from '@product/game-session-harness/game-navigation';
import { makeGameSessionMove } from '@product/game-session-harness/game-session-moves';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import {
  returnToLobby,
  returnToOwnSpace,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  returnToTabs,
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { otherDevice } from '@product/test-world-harness/platform';
import { openConformanceHarness } from './conformance-world';
import { present } from './present-value';

const DELIVERED_WITHIN_MS = 5_000;

async function playTheComputer(s: OpenHarness) {
  await s.apply(openGameSessions, 'alice', 'chess', 'vs-bot');
  const ui = await s.read(actorUi, 'alice');
  await ui.get('game-session-start').tap();
  await ui.get('game-session-board').expect.visible();
  await s.apply(makeGameSessionMove, 'alice', 'chess');
  const { current } = await s.read(gameSessionView, 'alice');
  return present(current, 'game against the computer').id;
}

async function roomsOnServer(s: OpenHarness) {
  const spaces = await s.read(({ harness }) =>
    harness.serverSql.sqlClient.query(
      sql<{ id: string }>`SELECT id FROM spaces ORDER BY id`
    )
  );
  return s.read(({ harness }) =>
    spaces.map(({ id }) => {
      const room = harness.roomNode.inspect(`space:${id}`);
      return {
        game: GameSessionsAttr.from(room?.committedState ?? {}).current?.id,
        places: room?.roster.map(({ clientId }) => clientId.split(':')[0]),
      };
    })
  );
}

async function gameIsKept(s: OpenHarness, gameId: string) {
  await s.advanceTime(DELIVERED_WITHIN_MS);
  expect(await roomsOnServer(s)).toEqual([{ game: gameId, places: ['away'] }]);
  await s.apply(returnToOwnSpace, 'alice');
  await s.advanceTime(DELIVERED_WITHIN_MS);
  const { current } = await s.read(gameSessionView, 'alice');
  expect(current).toMatchObject({ id: gameId, status: 'active' });
}

test('a guest who leaves their first game and signs in keeps it, on every device', async () => {
  await using s = await openConformanceHarness();
  await s.apply(startSpace, 'alice');
  const gameId = await playTheComputer(s);
  expect(await roomsOnServer(s)).toEqual([]);
  await s.apply(returnToLobby, 'alice');
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await gameIsKept(s, gameId);

  const phone = otherDevice('alice');
  await s.apply(signInWithGoogleAsAccount, phone, 'alice');
  await s.apply(returnToTabs, phone);
  await s.apply(returnToOwnSpace, phone);
  const seen = await s.until((world) => gameSessionView(world, phone), {
    pred: ({ current }) => current?.id === gameId,
  });
  expect(seen.current?.status).toBe('active');
}, 240_000);

// regression: offline-game-lost-after-leaving-the-space
test('a game played offline is kept when the connection returns after leaving the space', async () => {
  await using s = await openConformanceHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(returnToTabs, 'alice');
  await s.apply(startSpace, 'alice');
  await s.advanceTime(DELIVERED_WITHIN_MS);
  present(
    await s.read(readSpaceLink, 'alice'),
    'a shared space before losing the connection'
  );
  await s.apply(partition, 'alice');
  const gameId = await playTheComputer(s);
  await s.apply(returnToLobby, 'alice');
  await s.apply(restoreActorConnection, 'alice');
  await gameIsKept(s, gameId);
}, 240_000);
