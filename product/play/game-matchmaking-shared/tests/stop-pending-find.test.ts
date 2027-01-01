import { expect, test } from 'bun:test';
import sql from '@platform/sql-shared/sql';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { stopFindingOpponentMutation } from '@product/game-matchmaking-shared/stop-finding-opponent-mutation';
import { deviceControlFixture, OLD_CONTROL } from './device-control-fixture';

async function searches(controlled = false) {
  const { db, env: server } = await deviceControlFixture();
  await db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'aborted'`);
  const { rooms, ...identity } = server;
  const env = controlled ? { ...identity, rooms } : identity;
  const control = controlled
    ? { spaceId: 'own-space', spaceControl: OLD_CONTROL }
    : {};
  const ticket = (requestId: string) =>
    opponentSearchId(env.actorId, requestId);
  const find = (requestId: string) =>
    db.transaction((tx) =>
      findOpponentMutation.run(
        { tx, env },
        {
          ...control,
          spaceId: 'own-space',
          timeControl: 'four-seat-reference/5+0',
          requestId,
        }
      )
    );
  const stop = (requestId: string, searchId: string, pendingFind?: string) =>
    db.transaction((tx) =>
      stopFindingOpponentMutation.run(
        { tx, env },
        {
          ...control,
          requestId,
          searchId,
          ...(pendingFind === undefined ? {} : { pendingFind }),
        }
      )
    );
  const expectWaiting = async (requestId?: string) => {
    const expected = requestId ? [{ id: ticket(requestId) }] : [];
    expect(
      await db.query(sql<{ id: string }>`
      SELECT id FROM matchmaking_waiting
      WHERE owner_id = ${env.actorId} AND deleted_at IS NULL
    `)
    ).toEqual(expected);
    expect(
      await db.query(sql<{ id: string }>`
      SELECT search_id AS id FROM chess_opponent_searches
      WHERE owner_id = ${env.actorId} AND standing = 'waiting' AND deleted_at IS NULL
    `)
    ).toEqual(expected);
  };
  return { db, find, stop, ticket, expectWaiting };
}

test.each([false, true])(
  'a Stop request ID blocks only its original pending Find with device control %s',
  async (controlled) => {
    const { db, find, stop, ticket, expectWaiting } =
      await searches(controlled);
    try {
      await stop('stop1', ticket('find1'), 'find1');
      await stop('stop1', ticket('find2'), 'find2');
      await expect(find('find1')).rejects.toMatchObject({
        code: 'CHESS_UNAVAILABLE',
      });
      await expectWaiting();
      await find('find2');
      await expectWaiting('find2');
      await stop('stop1', ticket('find1'), 'find1');
      await stop('stop2', ticket('find1'), 'find1');
      await expectWaiting('find2');
    } finally {
      await db.disconnect();
    }
  }
);

test('an ordinary Stop and a mismatched pending Find cannot reserve or remove a ticket', async () => {
  const { db, find, stop, ticket, expectWaiting } = await searches();
  try {
    const missing = { code: 'CHESS_NO_SEARCH' };
    await expect(stop('ordinary', ticket('find2'))).rejects.toMatchObject(
      missing
    );
    await expect(stop('wrong', ticket('find2'), 'find1')).rejects.toMatchObject(
      missing
    );
    await expectWaiting();
    await find('find2');
    await expect(stop('stale', ticket('find2'), 'find1')).rejects.toMatchObject(
      missing
    );
    await expectWaiting('find2');
  } finally {
    await db.disconnect();
  }
});
