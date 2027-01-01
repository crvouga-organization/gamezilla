import { expect, test } from 'bun:test';
import {
  attachRequestReadScope,
  createRequestReadScope,
  type RequestReadScope,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { opponentSearchId } from '@product/game-matchmaking-search-shared/search-config';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { readAlreadyLooking } from '@product/game-matchmaking-shared/opponent-search';
import { renewOpponentSearchMutation } from '@product/game-matchmaking-shared/search-projection';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import { deviceControlFixture, OLD_CONTROL } from './device-control-fixture';

const ALREADY_LOOKING = { code: 'CHESS_ALREADY_LOOKING' };

async function unsweptSearch(withRooms = true) {
  const { db, env: server } = await deviceControlFixture();
  const { rooms, serverNow: _serverNow, ...identity } = server;
  const env = withRooms ? { ...identity, rooms } : identity;
  await db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'aborted'`);
  const ticket = (requestId: string) =>
    opponentSearchId(env.actorId, requestId);
  const find = (
    requestId: string,
    elapsedMs: number,
    { local, scope }: { local?: boolean; scope?: RequestReadScope } = {}
  ) =>
    db.transaction(async (raw) => {
      const now = () => new Date(CASE_NOW_MS + elapsedMs);
      const mutationEnv = local
        ? { ...identity, now }
        : { ...env, serverNow: now };
      const { tx } = wrapMutationDb(
        attachRequestReadScope(raw, scope),
        mutationEnv
      );
      const args = {
        requestId,
        spaceControl: OLD_CONTROL,
        timeControl:
          requestId === 'first'
            ? 'four-seat-reference/5+0'
            : 'four-seat-reference/10+0',
      };
      if (!local) findOpponentMutation.readAhead?.(tx, args, env);
      await findOpponentMutation.run({ tx, env: mutationEnv }, args);
    });
  await find('first', 0);
  const active = () =>
    db.query(
      sql<{
        id: string;
      }>`SELECT id FROM matchmaking_waiting WHERE deleted_at IS NULL`
    );
  return { db, env, find, ticket, active };
}

test.each([true, false])(
  'Find replaces one expired wait before the pairing pass at 30 seconds (rooms %s)',
  async (withRooms) => {
    const { db, find, ticket, env, active } = await unsweptSearch(withRooms);
    const owner = env.actorId;
    try {
      await expect(find('early', 29_999)).rejects.toMatchObject(
        ALREADY_LOOKING
      );
      await db.run(sql`INSERT INTO chess_multiplayer_ratings (id, owner_id, speed, rating)
      VALUES ('rapid', ${owner}, 'four-seat-reference:rapid', 1680)`);
      await find('first', 30_000);
      await find('next', 30_000);
      await find('first', 30_001);
      await expect(find('third', 30_001)).rejects.toMatchObject(
        ALREADY_LOOKING
      );
      expect(await active()).toEqual([{ id: ticket('next') }]);
      expect(
        await db.query(sql<{
          id: string;
          ended_at: number | null;
          primary_rating: number;
        }>`SELECT id, ended_at, primary_rating FROM matchmaking_waiting
      WHERE owner_id = ${owner} ORDER BY joined_at`)
      ).toEqual([
        {
          id: ticket('first'),
          ended_at: CASE_NOW_MS + 30_000,
          primary_rating: 1500,
        },
        { id: ticket('next'), ended_at: null, primary_rating: 1680 },
      ]);
      expect(
        await db.query(sql<{
          id: string;
          lease_until_ms: number;
        }>`SELECT w.id, s.lease_until_ms FROM matchmaking_waiting w
      JOIN matchmaking_owners o ON o.id = w.owner_id AND o.current_id = w.id
      JOIN chess_opponent_searches s ON s.owner_id = o.id AND s.search_id = w.id
      WHERE w.owner_id = ${owner} AND w.deleted_at IS NULL AND s.standing = 'waiting'`)
      ).toEqual([{ id: ticket('next'), lease_until_ms: CASE_NOW_MS + 60_000 }]);
    } finally {
      await db.disconnect();
    }
  }
);

test('local Find defers the lease decision to the server even on a slow device clock', async () => {
  const { db, find, ticket, active } = await unsweptSearch();
  try {
    await find('slow-clock', 25_000, { local: true });
    await find('next', 30_000, { local: true });
    expect(await active()).toEqual([{ id: ticket('first') }]);
  } finally {
    await db.disconnect();
  }
});

test('a renewal committed after read-ahead protects the current wait', async () => {
  const { db, env, find, ticket, active } = await unsweptSearch();
  try {
    const scope = createRequestReadScope();
    await db.transaction((tx) =>
      readAlreadyLooking(attachRequestReadScope(tx, scope), env.actorId)
    );
    await db.transaction((tx) =>
      renewOpponentSearchMutation.run(
        {
          tx,
          env: { ...env, serverNow: () => new Date(CASE_NOW_MS + 29_999) },
        },
        { searchId: ticket('first'), spaceControl: OLD_CONTROL }
      )
    );
    await expect(find('next', 30_000, { scope })).rejects.toMatchObject(
      ALREADY_LOOKING
    );
    expect(await active()).toEqual([{ id: ticket('first') }]);
  } finally {
    await db.disconnect();
  }
});

test('an expired projection cannot evict a different current ticket', async () => {
  const { db, find, ticket, active } = await unsweptSearch();
  try {
    await db.run(
      sql`UPDATE chess_opponent_searches SET search_id = 'obsolete'`
    );
    await expect(find('next', 38_000)).rejects.toMatchObject(ALREADY_LOOKING);
    expect(await active()).toEqual([{ id: ticket('first') }]);
  } finally {
    await db.disconnect();
  }
});

test('an expired wait still requires a free game slot', async () => {
  const { db, find, ticket, active } = await unsweptSearch();
  try {
    await db.run(sql`UPDATE chess_multiplayer_games SET outcome = 'ongoing'`);
    await expect(find('next', 38_000)).rejects.toMatchObject({
      code: 'limit_reached',
    });
    expect(await active()).toEqual([{ id: ticket('first') }]);
  } finally {
    await db.disconnect();
  }
});
