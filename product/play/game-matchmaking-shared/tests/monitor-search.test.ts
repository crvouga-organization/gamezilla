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
import {
  endSpaceSearches,
  renewOpponentSearchMutation,
} from '@product/game-matchmaking-shared/search-projection';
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

async function renew(
  db: Awaited<ReturnType<typeof openLobbyDatabase>>,
  nowMs: number,
  owner: string,
  spaceId = owner
) {
  const rows = await db.query(
    sql<{
      search_id: string;
    }>`SELECT search_id FROM chess_opponent_searches WHERE owner_id=${owner}`
  );
  const searchId = rows[0]?.search_id;
  if (!searchId) throw new Error('Expected an existing search');
  const env = {
    ...mutationEnvFor('account without a subscription', nowMs),
    actorId: owner,
    accountId: owner,
  };
  await db.transaction((tx) =>
    renewOpponentSearchMutation.run({ tx, env }, { spaceId, searchId })
  );
}

async function lobby() {
  const db = await openLobbyDatabase();
  await reconcileOutbox(db);
  let nowMs = CASE_NOW_MS;
  let ids = 0;
  const createId = () => `generated-${++ids}`;
  async function find(
    actorId: string,
    kind: 'monitor' | 'person' | 'bot' | 'legacy',
    stakes?: 'rated' | 'casual'
  ) {
    const env = {
      ...mutationEnvFor('account without a subscription', nowMs),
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
          stakes,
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
    heartbeat: (owner: string, spaceId = owner) =>
      renew(db, nowMs, owner, spaceId),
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
  const { db, find, form, advance, heartbeat } = await lobby();
  try {
    await find('legacy', 'legacy');
    await find('abandoned', 'monitor');
    await find('human', 'person');
    for (let i = 0; i < 6; i++) {
      advance(20_000);
      await heartbeat('human');
    }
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

test.each(['leave', 'end', 'offline'] as const)(
  'a search cannot pair after %s even when the last seat arrives',
  async (event) => {
    const { db, find, form, advance, heartbeat } = await lobby();
    try {
      await find('departed', 'person');
      if (event === 'leave')
        await db.run(
          sql`UPDATE spaces SET stopped_at = ${new Date(CASE_NOW_MS).toISOString()} WHERE id = 'departed'`
        );
      if (event === 'end')
        await db.run(
          sql`UPDATE spaces SET ended_at = ${new Date(CASE_NOW_MS).toISOString()} WHERE id = 'departed'`
        );
      if (event === 'offline') advance(30_000);
      await heartbeat('departed');
      for (const person of ['one', 'two', 'three'])
        await find(person, 'person');
      await form();
      expect(
        await db.query(
          sql<{
            standing: string;
          }>`SELECT standing FROM chess_opponent_searches WHERE owner_id = 'departed'`
        )
      ).toEqual([{ standing: 'ended' }]);
      expect(
        await db.query(
          sql<{
            id: string;
          }>`SELECT id FROM matchmaking_waiting WHERE owner_id = 'departed' AND deleted_at IS NULL`
        )
      ).toEqual([]);
      expect(
        await db.query(
          sql<{ id: string }>`SELECT id FROM chess_multiplayer_games`
        )
      ).toEqual([]);
      await find('four', 'person');
      expect([...(await form())].sort()).toEqual([
        'four',
        'one',
        'three',
        'two',
      ]);
    } finally {
      await db.disconnect();
    }
  }
);

test('departure delivery is scoped to the original space and never ends a formed game', async () => {
  const { db, find, form } = await lobby();
  const depart = (space: string, member: string | null) =>
    db.transaction((tx) => endSpaceSearches(tx, space, member, CASE_NOW_MS));
  try {
    await find('alice', 'person');
    expect(await depart('alice', 'watcher')).toEqual([]);
    expect(await depart('other', null)).toEqual([]);
    expect(await depart('alice', 'alice')).toEqual(['alice']);
    expect(await depart('alice', 'alice')).toEqual([]);
    for (const id of ['a', 'b', 'c', 'd']) await find(id, 'person');
    expect(await form()).toHaveLength(4);
    expect(await depart('a', null)).toEqual([]);
    expect(
      await db.query(
        sql<{
          standing: string;
        }>`SELECT standing FROM chess_opponent_searches WHERE owner_id='a'`
      )
    ).toEqual([{ standing: 'matched' }]);
  } finally {
    await db.disconnect();
  }
});

test('a quiet pool widens only the rating range and fills as soon as enough like-minded players arrive', async () => {
  const { db, find, form, advance, heartbeat } = await lobby();
  try {
    await find('a', 'person', 'rated');
    await find('b', 'person', 'casual');
    await find('c', 'person');
    await find('d', 'person', 'rated');
    for (let i = 0; i < 3; i++) {
      advance(20_000);
      for (const id of ['a', 'b', 'c', 'd']) await heartbeat(id);
      expect(await form()).toEqual([]);
    }
    await find('e', 'person', 'casual');
    await find('f', 'person', 'casual');
    expect([...(await form())].sort()).toEqual(['b', 'c', 'e', 'f']);
    await find('g', 'person', 'rated');
    await find('h', 'person', 'rated');
    expect([...(await form())].sort()).toEqual(['a', 'd', 'g', 'h']);
    expect(
      await db.query(
        sql<{
          stakes: string;
        }>`SELECT stakes FROM chess_multiplayer_games ORDER BY stakes`
      )
    ).toEqual([{ stakes: 'casual' }, { stakes: 'rated' }]);
  } finally {
    await db.disconnect();
  }
});

test('a ticket from before the pools split ends even if the client keeps renewing it', async () => {
  const { db, find, form, heartbeat } = await lobby();
  try {
    await find('legacy-ticket', 'person', 'rated');
    await db.run(
      sql`UPDATE matchmaking_waiting SET partition_signature=${'["four-seat-reference.5+0"]'} WHERE owner_id='legacy-ticket'`
    );
    await heartbeat('legacy-ticket');
    expect(await form()).toEqual([]);
    expect(
      await db.query(
        sql<{
          standing: string;
        }>`SELECT standing FROM chess_opponent_searches WHERE owner_id='legacy-ticket'`
      )
    ).toEqual([{ standing: 'ended' }]);
  } finally {
    await db.disconnect();
  }
});
