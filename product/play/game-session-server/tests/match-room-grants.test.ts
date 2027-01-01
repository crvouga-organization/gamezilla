import { expect, test } from 'bun:test';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  propagateRequestMeta,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  MATCH_GAME_KEY,
  matchRoomTopic,
} from '@product/game-matchmaking-shared/match-room';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { multiplayerRoomGrants } from '@product/game-session-server/multiplayer-room-server';
import { watchedPosition } from '@product/game-session-server/watch-match';
import {
  base64UrlEncode,
  STANDARD_START_FEN,
} from '@product/match-history-shared/match-history-codec';
import {
  registerChessHistoryCodecLoader,
  resetRegisteredChessHistoryCodecForTests,
} from '@product/match-history-shared/match-history-codec-registry';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { openConformanceDb } from '@product/permissions-shared/world';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { SPACES_TABLES } from '@product/spaces-shared/tables';

import { watchRequest } from './watch-request';

const NOW_MS = Date.parse('2026-12-18T17:00:00.000Z');
const NOW_ISO = new Date(NOW_MS).toISOString();

async function seedActiveSpaceMatch(db: SqlClient): Promise<void> {
  await db.run(sql`INSERT INTO spaces (
    id, host_id, host_member_id, host_account_id, created_at, updated_at, deleted_at
  ) VALUES (
    ${'space-1'}, ${'host-1'}, ${'host-1'}, ${null},
    ${NOW_ISO}, ${NOW_ISO}, ${null}
  )`);
  await db.run(sql`INSERT INTO spaces_users (
    id, space_id, user_id, joined, created_at, updated_at, deleted_at
  ) VALUES (
    ${spaceUserEntityId('space-1', 'guest-1')}, ${'space-1'}, ${'guest-1'}, ${true},
    ${NOW_ISO}, ${NOW_ISO}, ${null}
  )`);
  await db.run(sql`INSERT INTO chess_multiplayer_games(id,white_id,black_id,outcome,stakes,fen,pgn,revision,turn)
    VALUES ('game-1','host-1','opponent','ongoing','casual','public-board','',0,'host-1')`);
  await db.run(sql`INSERT INTO chess_multiplayer_players (
    id, owner_id, game_id, created_at, updated_at, deleted_at
  ) VALUES (
    ${'player-1'}, ${'host-1'}, ${'game-1'},
    ${NOW_ISO}, ${NOW_ISO}, ${null}
  )`);
}

test('multiplayerRoomGrants ignores non-match topics', async () => {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
  ]);
  try {
    expect(
      await multiplayerRoomGrants({
        db,
        topic: 'other:game-1',
        actor: { memberId: 'host-1', deviceId: 'dev-host', accountId: null },
        nowMs: NOW_MS,
      })
    ).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test.each(['ongoing', 'black'] as const)(
  'only seated players can reach the player socket for moves arriving with outcome %s',
  async (outcome) => {
    const db = await openConformanceDb([
      ...SPACES_TABLES,
      ...MULTIPLAYER_TABLES,
      ...FRIENDS_TABLES,
      ...BILLING_TABLES,
    ]);
    try {
      await seedActiveSpaceMatch(db);
      await db.run(sql`UPDATE chess_multiplayer_games
      SET outcome = ${outcome} WHERE id = 'game-1'`);
      const topic = matchRoomTopic('game-1');
      const grantsFor = (
        memberId: string,
        accountId: string | null = memberId
      ) =>
        multiplayerRoomGrants({
          db,
          topic,
          actor: { memberId, deviceId: memberId, accountId },
          nowMs: NOW_MS,
        });

      const expectPlayerGrants = async (memberId: string) => {
        const grants = await grantsFor(memberId);
        expect(grants).toContain(PERMISSION.gameMultiplayerWatch);
        expect(grants).toContain(PERMISSION.gameMultiplayerPlay);
        expect(grants).toContain(PERMISSION.gameMultiplayerResign);
      };

      await expectPlayerGrants('host-1');
      expect(await grantsFor('host-1', null)).toEqual([]);
      expect(await grantsFor('guest-1')).toEqual([]);
      expect(await grantsFor('outsider-1')).toEqual([]);

      await db.run(sql`UPDATE chess_multiplayer_games
      SET black_id = 'guest-1' WHERE id = 'game-1'`);
      await expectPlayerGrants('guest-1');

      await db.run(
        sql`UPDATE chess_multiplayer_players SET deleted_at = ${NOW_ISO}`
      );
      expect(await grantsFor('host-1')).toEqual([]);
    } finally {
      await db.disconnect();
    }
  }
);

test('multiplayerRoomGrants denies guests blocked in either direction by a seated player', async () => {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
  ]);
  try {
    await seedActiveSpaceMatch(db);
    await db.run(sql`INSERT INTO friends_blocks (
      id, blocker_id, blocked_id, created_at, updated_at, deleted_at
    ) VALUES (${'block-1'}, ${'host-1'}, ${'guest-1'}, ${NOW_ISO}, ${NOW_ISO}, ${null})`);
    const grants = await multiplayerRoomGrants({
      db,
      topic: matchRoomTopic('game-1'),
      actor: { memberId: 'guest-1', deviceId: 'guest-1', accountId: 'guest-1' },
      nowMs: NOW_MS,
    });
    expect(grants).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('everything that decides who may enter a match room is asked for at once', async () => {
  const stored = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
    ...BILLING_TABLES,
  ]);
  try {
    await seedActiveSpaceMatch(stored);
    const scoped = withScopedRequestCache(stored);
    let waves = 0;
    let inFlight = 0;
    const db = propagateRequestMeta<SqlClient>(scoped, {
      ...scoped,
      query: async (statement) => {
        if (inFlight === 0) waves += 1;
        inFlight += 1;
        await new Promise((resolve) => setImmediate(resolve));
        try {
          return await scoped.query(statement);
        } finally {
          inFlight -= 1;
        }
      },
    });
    const grants = await multiplayerRoomGrants({
      db,
      topic: matchRoomTopic('game-1'),
      actor: {
        memberId: 'host-1',
        deviceId: 'tablet',
        accountId: 'host-1',
      },
      nowMs: NOW_MS,
    });
    expect(grants).toContain(PERMISSION.gameMultiplayerWatch);
    expect(waves).toBe(1);
  } finally {
    await stored.disconnect();
  }
});

async function watchFixture() {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...PROFILE_TABLES,
    ...FRIENDS_TABLES,
  ]);
  await seedActiveSpaceMatch(db);
  const reads: string[] = [];
  const watch = (person = 'guest-1', space = 'space-1') =>
    watchedPosition(
      db,
      {
        read: async (topic) => {
          reads.push(topic);
          return {
            [MATCH_GAME_KEY]: {
              id: 'game-1',
              white_id: 'host-1',
              black_id: 'opponent',
              fen: 'live-board',
              pgn: 'e4',
              revision: 1,
              turn: 'opponent',
              outcome: 'ongoing',
              reason: null,
              paused_at_ms: null,
              white_ms: 20000,
              black_ms: 30000,
              private: 'secret-room',
              draw_votes: 'secret-vote',
            },
          };
        },
      },
      { spaceId: space, viewer: person, gameId: 'game-1' }
    );
  return { db, watch, reads };
}

test('a guest only gets the public board, including unsaved moves, and settlement costs no room read', async () => {
  const { db, watch, reads } = await watchFixture();
  try {
    await db.run(
      sql`INSERT INTO chess_multiplayer_hidden(id,game_id,hidden) VALUES ('h','game-1','secret-deal')`
    );
    await db.run(
      sql`INSERT INTO chess_multiplayer_hands(id,owner_id,game_id,hand) VALUES ('hand','opponent','game-1','secret-hand')`
    );
    await db.run(
      sql`INSERT INTO chess_multiplayer_setups(id,owner_id,game_id,setup) VALUES ('s','host-1','game-1','secret-fleet')`
    );
    expect(await watch('outside')).toBeNull();
    expect(await watch('host-1')).toBeNull();
    const board = await watch();
    expect(board).toMatchObject({
      fen: 'live-board',
      pgn: 'e4',
      white_ms: 20000,
      black_ms: 30000,
    });
    expect(JSON.stringify(board)).not.toContain('secret');
    await db.run(sql`UPDATE chess_multiplayer_games SET outcome='draw'`);
    expect(await watch()).toMatchObject({ outcome: 'draw' });
    expect(reads).toEqual([matchRoomTopic('game-1')]);
  } finally {
    await db.disconnect();
  }
});

test('rated and unknown stakes need a current host friendship, either block direction and every seat veto viewing', async () => {
  const { db, watch, reads } = await watchFixture();
  try {
    await db.run(
      sql`UPDATE chess_multiplayer_games SET stakes='rated', red_id='third'`
    );
    expect(await watch()).toBeNull();
    await db.run(sql`UPDATE chess_multiplayer_games SET stakes=NULL`);
    expect(await watch()).toBeNull();
    await db.run(sql`UPDATE chess_multiplayer_games SET stakes='rated'`);
    await db.run(
      sql`INSERT INTO friends_friendships(id,user_low,user_high) VALUES ('f','guest-1','host-1')`
    );
    expect(await watch()).not.toBeNull();
    await db.run(
      sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('b','opponent','guest-1')`
    );
    expect(await watch()).toBeNull();
    await db.run(
      sql`UPDATE friends_blocks SET blocker_id='guest-1', blocked_id='third'`
    );
    expect(await watch()).toBeNull();
    await db.run(sql`UPDATE friends_blocks SET deleted_at=${NOW_ISO}`);
    await db.run(
      sql`INSERT INTO profile_privacy_settings(id,owner_id,presence_visibility) VALUES ('ps','third','nobody')`
    );
    expect(await watch()).toBeNull();
    await db.run(
      sql`UPDATE profile_privacy_settings SET presence_visibility='friends'`
    );
    expect(await watch()).toBeNull();
    await db.run(
      sql`UPDATE profile_privacy_settings SET presence_visibility='everyone'`
    );
    expect(await watch()).not.toBeNull();
    await db.run(sql`UPDATE friends_friendships SET deleted_at=${NOW_ISO}`);
    expect(await watch()).toBeNull();
    expect(reads).toHaveLength(2);
  } finally {
    await db.disconnect();
  }
});

test('the ninth joined viewer is denied even across spaces until a place opens', async () => {
  const { db, watch } = await watchFixture();
  try {
    await db.run(
      sql`INSERT INTO spaces(id,host_id,host_member_id) VALUES ('space-2','opponent','opponent')`
    );
    await db.run(
      sql`INSERT INTO chess_multiplayer_players(id,owner_id,game_id) VALUES ('p2','opponent','game-1')`
    );
    for (let i = 2; i <= 9; i++) {
      const user = 'guest-' + String(i);
      await db.run(
        sql`INSERT INTO spaces_users(id,space_id,user_id,joined,created_at) VALUES (${user},'space-2',${user},${true},${NOW_ISO})`
      );
    }
    expect(await watch('guest-8', 'space-2')).not.toBeNull();
    expect(await watch('guest-9', 'space-2')).toBeNull();
    await db.run(
      sql`UPDATE spaces_users SET joined=${false} WHERE user_id='guest-1'`
    );
    expect(await watch()).toBeNull();
    expect(await watch('guest-9', 'space-2')).not.toBeNull();
  } finally {
    await db.disconnect();
  }
});

test('the watch endpoint has no command transport and ignores a forged viewer id', async () => {
  const { db } = await watchFixture();
  const reads: string[] = [];
  const request = watchRequest(db, {
    read: async (topic) => {
      reads.push(topic);
      return {};
    },
  });
  const path = '/watch-match?space=space-1&game=game-1&viewer=guest-1';
  const headers = { Authorization: 'Bearer guest-session' };
  try {
    expect((await request(path)).status).toBe(401);
    const outsider = await request(path, {
      headers: { Authorization: 'Bearer outsider-session' },
    });
    expect(outsider.status).toBe(403);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await request(path, {
        headers,
        method,
        body: JSON.stringify({ type: 'move', uci: 'e2e4' }),
      });
      expect(response.status).toBe(404);
    }
    expect(
      (await request(path, { headers: { ...headers, Upgrade: 'websocket' } }))
        .status
    ).toBe(400);
    expect(reads).toEqual([]);
    const response = await request(path, { headers });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(await response.json()).toMatchObject({ fen: 'public-board' });
    expect(reads).toEqual([matchRoomTopic('game-1')]);
  } finally {
    await db.disconnect();
  }
});

test('multiplayerRoomGrants grants seated standalone players without spaces while denying outsiders and blocked opponents', async () => {
  const db = await openConformanceDb([
    ...SPACES_TABLES,
    ...MULTIPLAYER_TABLES,
    ...FRIENDS_TABLES,
    ...BILLING_TABLES,
  ]);
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id, white_id, black_id, outcome, stakes, fen, pgn, revision, turn)
      VALUES ('standalone-1', 'alice', 'bob', 'ongoing', 'casual', 'public-board', '', 0, 'alice')`);
    await db.run(sql`INSERT INTO chess_multiplayer_players (
      id, owner_id, game_id, created_at, updated_at, deleted_at
    ) VALUES
      ('pa', 'alice', 'standalone-1', ${NOW_ISO}, ${NOW_ISO}, ${null}),
      ('pb', 'bob', 'standalone-1', ${NOW_ISO}, ${NOW_ISO}, ${null})`);
    const grantsFor = (memberId: string, accountId: string | null = memberId) =>
      multiplayerRoomGrants({
        db,
        topic: matchRoomTopic('standalone-1'),
        actor: { memberId, deviceId: memberId, accountId },
        nowMs: NOW_MS,
      });
    const aliceGrants = await grantsFor('alice');
    expect(aliceGrants).toContain(PERMISSION.gameMultiplayerWatch);
    expect(aliceGrants).toContain(PERMISSION.gameMultiplayerPlay);
    expect(aliceGrants).toContain(PERMISSION.gameMultiplayerResign);
    expect(await grantsFor('alice', null)).toEqual([]);
    expect(await grantsFor('outsider')).toEqual([]);
    await db.run(sql`INSERT INTO friends_blocks (
      id, blocker_id, blocked_id, created_at, updated_at, deleted_at
    ) VALUES ('blk-s', 'alice', 'bob', ${NOW_ISO}, ${NOW_ISO}, ${null})`);
    expect(await grantsFor('bob')).toEqual([]);
    expect(await grantsFor('alice')).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('watchedPosition hydrates archived finished PGN and omits temporary archive columns', async () => {
  const { db, watch } = await watchFixture();
  const payload = 'AQYHJ2OEECI5iOdsXQ';
  const meta = 70369285769745;
  registerChessHistoryCodecLoader(async () => ({
    version: 1,
    encode: () => ({
      ok: false,
      error: { code: 'unused', message: 'unused' },
    }),
    decode: (bytes) => {
      expect(base64UrlEncode(bytes)).toBe(payload);
      return {
        ok: true,
        value: {
          version: 1,
          startFen: STANDARD_START_FEN,
          finalFen: 'final-fen',
          moves: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'].map(
            (san) => ({
              uci: san,
              san,
              beforeFen: STANDARD_START_FEN,
              afterFen: 'final-fen',
            })
          ),
          remainingClocksMs: null,
          clockResolutionPolicy: 'replay-only',
          moveByteLength: 4,
          clockByteLength: 5,
        },
      };
    },
  }));
  try {
    const ongoing = await watch();
    for (const key of ['mh_m', 'mh_p', 'mh_w', 'mh_b']) {
      expect(key in (ongoing ?? {})).toBe(false);
    }
    await db.run(
      sql`UPDATE chess_multiplayer_games SET outcome='white', pgn='', fen='final-fen' WHERE id='game-1'`
    );
    await db.run(
      sql`INSERT INTO match_history (id, white_id, black_id, meta, payload, created_at, updated_at)
        VALUES ('game-1', 'host-1', 'opponent', ${meta}, ${payload}, ${NOW_ISO}, ${NOW_ISO})`
    );
    const finished = await watch();
    expect(finished?.pgn).toContain(
      '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
    );
    for (const key of ['mh_m', 'mh_p', 'mh_w', 'mh_b']) {
      expect(key in (finished ?? {})).toBe(false);
    }
  } finally {
    resetRegisteredChessHistoryCodecForTests();
    await db.disconnect();
  }
});
