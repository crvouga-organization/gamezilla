import { expect, test } from 'bun:test';
import {
  matchmakingActivePartitions,
  matchmakingMatched,
  matchmakingOwners,
  matchmakingRequests,
  matchmakingRestrictions,
  matchmakingWaiting,
} from '@platform/matchmaking-sql-shared/tables';
import { reconcileOutbox } from '@platform/outbox-shared/reconcile';
import sql from '@platform/sql-shared/sql';
import { authExternalAccounts } from '@product/auth-shared/tables';
import { friendsBlocks } from '@product/friends-shared/tables';
import { findOpponentMutation } from '@product/game-matchmaking-shared/find-opponent-mutation';
import { formGameMatches } from '@product/game-matchmaking-shared/match-handoff';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { CASE_NOW_MS } from '@product/permissions-shared/people';
import {
  mutationEnvFor,
  openConformanceDb,
} from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { billing } from './find-local-fixture';
import { MULTISEAT_GAMES } from './multiseat-fixture';

function openLobbyDatabase() {
  return openConformanceDb([
    ...MULTIPLAYER_TABLES,
    ...SPACES_TABLES,
    ...PROFILE_TABLES,
    billing,
    friendsBlocks,
    authExternalAccounts,
    matchmakingActivePartitions,
    matchmakingMatched,
    matchmakingOwners,
    matchmakingRequests,
    matchmakingRestrictions,
    matchmakingWaiting,
  ]);
}

async function lobby() {
  const db = await openLobbyDatabase();
  await reconcileOutbox(db);
  let nowMs = CASE_NOW_MS;
  let ids = 0;
  const createId = () => `generated-${++ids}`;
  async function find(
    actorId: string,
    kind: 'monitor' | 'person' | 'bot' | 'legacy'
  ) {
    const env = {
      ...mutationEnvFor('free account', nowMs),
      actorId,
      accountId: actorId,
      createId,
      turnGames: MULTISEAT_GAMES,
      isAnon: kind === 'bot',
      synthetic: kind === 'monitor' || kind === 'bot',
    };
    if (kind === 'monitor' || kind === 'legacy')
      await db.run(sql`INSERT INTO auth_external_accounts (id,user_id,provider,external_id)
        VALUES (${actorId},${actorId},'idp',${`synthetic-monitor:${actorId}`})`);
    await db.run(
      sql`INSERT INTO spaces (id, host_id, host_member_id) VALUES (${actorId}, ${actorId}, ${actorId})`
    );
    await db.transaction((tx) =>
      findOpponentMutation.run(
        { tx, env },
        {
          spaceId: actorId,
          requestId: 'find',
          timeControl: 'four-seat-reference/5+0',
        }
      )
    );
  }
  const form = () =>
    db.transaction((tx) =>
      formGameMatches(tx, { nowMs, createId }, MULTISEAT_GAMES)
    );
  return {
    db,
    find,
    form,
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}

test('Find keeps signed-in monitors separate from people and anonymous automated players in every seat', async () => {
  const { db, find, form } = await lobby();
  try {
    for (const id of ['a', 'b', 'c']) await find(id, 'monitor');
    await find('person', 'person');
    expect(await form()).toEqual([]);
    await find('bot', 'bot');
    await find('other', 'person');
    await find('last', 'person');
    expect([...(await form())].sort()).toEqual([
      'bot',
      'last',
      'other',
      'person',
    ]);
    await find('d', 'monitor');
    expect([...(await form())].sort()).toEqual(['a', 'b', 'c', 'd']);
  } finally {
    await db.disconnect();
  }
});

test('pre-isolation monitor waits and abandoned monitor searches end while ordinary waits survive', async () => {
  const { db, find, form, advance } = await lobby();
  try {
    await find('legacy', 'legacy');
    await find('abandoned', 'monitor');
    await find('human', 'person');
    advance(120_000);
    for (const id of ['a', 'b', 'c']) await find(id, 'monitor');
    for (const id of ['one', 'two']) await find(id, 'person');
    expect(await form()).toEqual([]);
    expect(
      await db.query(
        sql<{
          owner_id: string;
        }>`SELECT owner_id FROM chess_opponent_searches WHERE standing = 'ended' ORDER BY owner_id`
      )
    ).toEqual([{ owner_id: 'abandoned' }, { owner_id: 'legacy' }]);
    await find('three', 'person');
    expect([...(await form())].sort()).toEqual([
      'human',
      'one',
      'three',
      'two',
    ]);
  } finally {
    await db.disconnect();
  }
});
