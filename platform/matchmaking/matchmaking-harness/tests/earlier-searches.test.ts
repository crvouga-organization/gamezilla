import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  exampleAppSchema,
  RatingAttr,
  ratingWithin,
} from '@platform/matchmaking-harness/attrs';
import { MatchmakingImplSql } from '@platform/matchmaking-sql-server/matchmaking';
import {
  forgetEarlierSearches,
  REQUESTS_KEPT_MS,
} from '@platform/matchmaking-sql-shared/earlier-searches';
import { SqlClientImplBunSqlite } from '@platform/sql-client-sqlite-server/impl-bun-sqlite';
import sql from '@platform/sql-shared/sql';

const START_MS = 1_800_000_000_000;

async function openLobby() {
  const db = SqlClientImplBunSqlite.openMemory();
  await db.connect();
  let nowMs = START_MS;
  let ids = 0;
  const lobby = new MatchmakingImplSql({
    sqlClient: db,
    schema: exampleAppSchema({ partitionBy: 'region' }),
    tuning: { now: () => nowMs, createId: () => `id-${String(++ids)}` },
  });
  await lobby.ready();
  const search = async (ownerId: string): Promise<string> => {
    nowMs += 1_000;
    const { participantId } = await lobby.join({
      ownerId,
      requestId: `begin-${String(++ids)}`,
      data: { ...RatingAttr(1500) },
      formulas: [ratingWithin(50)],
    });
    await db.transaction((tx) => forgetEarlierSearches(tx, { ownerId, nowMs }));
    return present(participantId, 'the search that began');
  };
  const stop = (ownerId: string, participantId: string) =>
    lobby.leave({ ownerId, requestId: `stop-${String(++ids)}`, participantId });
  const stored = async (): Promise<readonly number[]> => {
    const [row] = await db.query(sql<{ w: number; m: number; r: number }>`
      SELECT (SELECT COUNT(*) FROM matchmaking_waiting) AS w,
             (SELECT COUNT(*) FROM matchmaking_matched) AS m,
             (SELECT COUNT(*) FROM matchmaking_requests) AS r`);
    return [row?.w ?? -1, row?.m ?? -1, row?.r ?? -1];
  };
  return {
    lobby,
    search,
    stop,
    stored,
    pass: (ms: number) => {
      nowMs += ms;
    },
    [Symbol.asyncDispose]: () => db.disconnect(),
  };
}

test('somebody who searches again and again leaves only their last search behind', async () => {
  await using world = await openLobby();
  const waiting = await world.search('bob');
  for (let again = 0; again < 6; again += 1)
    await world.stop('alice', await world.search('alice'));
  expect(await world.stored()).toEqual([2, 0, 13]);
  world.pass(REQUESTS_KEPT_MS);
  await world.search('alice');
  expect(await world.stored()).toEqual([2, 0, 2]);
  expect((await world.lobby.status('bob', waiting))?.status).toBe('waiting');
});

test('a match is remembered until everybody in it has moved on', async () => {
  await using world = await openLobby();
  await world.search('alice');
  const bobs = await world.search('bob');
  await world.lobby.tick();
  expect((await world.stored()).slice(0, 2)).toEqual([2, 2]);

  const next = await world.search('alice');
  const shown = await world.lobby.status('bob', bobs);
  expect(shown).toMatchObject({ status: 'matched', peers: [{}] });
  expect((await world.stored()).slice(0, 2)).toEqual([2, 2]);

  await world.search('bob');
  expect((await world.stored()).slice(0, 2)).toEqual([2, 0]);
  await world.lobby.tick();
  expect(await world.lobby.status('alice', next)).toMatchObject({
    status: 'matched',
    peers: [{}],
  });
  expect((await world.stored()).slice(0, 2)).toEqual([2, 2]);
});
