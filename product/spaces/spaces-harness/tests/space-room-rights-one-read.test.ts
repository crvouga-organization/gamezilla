import { expect, test } from 'bun:test';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  propagateRequestMeta,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import sql from '@platform/sql-shared/sql';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { openConformanceDb } from '@product/permissions-shared/world';
import { spaceUserEntityId } from '@product/space-membership-shared/participation-ids';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { serverSpaceByLink } from '@product/spaces-server/prefetch-space-memberships';
import { tellRoomOfAdmittedSeat } from '@product/spaces-server/space-room-admitted';
import { spaceRoomGrants } from '@product/spaces-server/space-room-grants';
import { mySpaceUsers } from '@product/spaces-shared/my-space-users-query';
import { mySpaces } from '@product/spaces-shared/my-spaces-query';
import { spaceByLink } from '@product/spaces-shared/space-queries';

const NOW_MS = Date.parse('2026-12-28T12:00:00.000Z');
const NOW = new Date(NOW_MS).toISOString();
const HOST = 'host-account';
const FRIEND = 'friend-account';
const GUEST = 'guest-account';

function countingWaves(inner: SqlClient) {
  let waves = 0;
  let inFlight = 0;
  const asked: string[] = [];
  const counted: SqlClient = {
    connect: () => inner.connect(),
    disconnect: () => inner.disconnect(),
    run: (statement) => inner.run(statement),
    prepare: (statement) => inner.prepare(statement),
    transaction: (work, mode) => inner.transaction(work, mode),
    query: async (statement) => {
      if (inFlight === 0) waves += 1;
      inFlight += 1;
      asked.push(statement.sql);
      await new Promise((resolve) => setImmediate(resolve));
      try {
        return await inner.query(statement);
      } finally {
        inFlight -= 1;
      }
    },
  };
  const db = propagateRequestMeta(inner, counted);
  return { db, waves: () => waves, asked };
}

async function openSpace(): Promise<SqlClient> {
  const db = await openConformanceDb(SPACE_TABLES);
  await db.run(sql`INSERT INTO spaces (
    id, host_id, host_member_id, host_account_id, visibility, created_at, updated_at
  ) VALUES (${'club'}, ${'phone'}, ${HOST}, ${HOST}, ${'private'}, ${NOW}, ${NOW})`);
  await db.run(sql`INSERT INTO spaces_users (
    id, space_id, user_id, joined, participation_revision, created_at, updated_at
  ) VALUES (${spaceUserEntityId('club', GUEST)}, ${'club'}, ${GUEST}, ${true}, ${3}, ${NOW}, ${NOW})`);
  await db.run(sql`INSERT INTO friends_friendships (
    id, user_low, user_high, created_at, updated_at
  ) VALUES (${'pair'}, ${FRIEND}, ${HOST}, ${NOW}, ${NOW})`);
  return db;
}

function rightsOf(db: SqlClient, memberId: string) {
  return spaceRoomGrants({
    db,
    topic: 'space:club',
    actor: { memberId, deviceId: `${memberId}-phone`, accountId: memberId },
    nowMs: NOW_MS,
  });
}

test('everything that decides who may enter a space is asked for at once', async () => {
  const stored = await openSpace();
  try {
    const rights: Record<string, boolean[]> = {};
    for (const person of [HOST, GUEST, FRIEND, 'stranger-account']) {
      const counted = countingWaves(withScopedRequestCache(stored));
      const grants = await rightsOf(counted.db, person);
      expect(counted.waves()).toBe(1);
      rights[person] = [
        grants.includes(PERMISSION.spacesParticipate),
        grants.includes(PERMISSION.spacesJoin),
      ];
    }
    expect(rights).toEqual({
      [HOST]: [true, true],
      [GUEST]: [true, true],
      [FRIEND]: [false, true],
      'stranger-account': [false, false],
    });
  } finally {
    await stored.disconnect();
  }
});

test('telling the room who was seated asks nothing that the last look already answered', async () => {
  const stored = await openSpace();
  try {
    const counted = countingWaves(withScopedRequestCache(stored));
    const told: unknown[] = [];
    const rooms: Pick<RoomServicePort, 'send'> = {
      send: async (topic, commandId, payload) => {
        told.push([topic, commandId, payload.payload]);
        return { ok: true, state: {} };
      },
    };
    const grants = await rightsOf(counted.db, GUEST);
    const looked = counted.asked.length;
    await tellRoomOfAdmittedSeat(rooms)({
      db: counted.db,
      topic: 'space:club',
      actor: { memberId: GUEST, deviceId: 'tablet', accountId: GUEST },
      grants,
      nowMs: NOW_MS,
    });
    expect(counted.asked.length).toBe(looked);
    expect(told).toEqual([
      [
        'space:club',
        `space-seat-seen:${GUEST}:7`,
        { memberId: GUEST, change: 'joined', revision: 7 },
      ],
    ]);
  } finally {
    await stored.disconnect();
  }
});

test.each([
  [HOST, GUEST],
  [GUEST, HOST],
])(
  'a public link and an old seat cannot override %s blocking %s',
  async (one, other) => {
    const db = await openSpace();
    try {
      await db.run(sql`UPDATE spaces SET visibility='public'`);
      await db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('block',${one},${other})`
      );
      const grants = await rightsOf(db, GUEST);
      expect(grants).not.toContain(PERMISSION.spacesJoin);
      expect(grants).not.toContain(PERMISSION.spacesParticipate);
      expect(await rightsOf(db, HOST)).toContain(PERMISSION.spacesParticipate);
      await db.run(sql`UPDATE friends_blocks SET deleted_at=${NOW}`);
      expect(await rightsOf(db, GUEST)).toContain(PERMISSION.spacesJoin);
    } finally {
      await db.disconnect();
    }
  }
);

test.each([
  [HOST, GUEST],
  [GUEST, HOST],
])(
  'stored and public space discovery hides the host when %s blocks %s',
  async (one, other) => {
    const db = await openSpace();
    try {
      await db.run(sql`UPDATE spaces SET visibility='public'`);
      const ctx: QueryCtx = {
        env: {
          actorId: GUEST,
          accountId: GUEST,
          deviceId: 'phone',
          isAnon: false,
          now: () => new Date(NOW_MS),
        },
        db: { query: (q) => db.query(sql<Record<string, unknown>>`${q}`) },
      };
      await db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('x',${one},${other})`
      );
      for (const query of [spaceByLink, serverSpaceByLink])
        expect(await query.run(ctx, { spaceId: 'club' })).toEqual({
          spaces: [],
        });
      expect(await mySpaces.run(ctx, {})).toEqual({ spaces: [] });
      expect(await mySpaceUsers.run(ctx, {})).toEqual({ spaces_users: [] });
    } finally {
      await db.disconnect();
    }
  }
);

test.each([
  [GUEST, FRIEND],
  [FRIEND, GUEST],
])(
  'a shared space keeps the host and hides the roster entry when %s blocks %s',
  async (one, other) => {
    const db = await openSpace();
    try {
      await db.run(sql`INSERT INTO spaces_users (id,space_id,user_id,joined)
        VALUES ('other','club',${FRIEND},TRUE)`);
      await db.run(sql`INSERT INTO friends_friendships(id,user_low,user_high)
        VALUES ('stale',${FRIEND},${GUEST})`);
      const ctx: QueryCtx = {
        env: {
          actorId: GUEST,
          accountId: GUEST,
          deviceId: 'phone',
          isAnon: false,
          now: () => new Date(NOW_MS),
        },
        db: { query: (q) => db.query(sql<Record<string, unknown>>`${q}`) },
      };
      expect((await mySpaceUsers.run(ctx, {}))['spaces_users']).toHaveLength(2);
      await db.run(
        sql`INSERT INTO friends_blocks(id,blocker_id,blocked_id) VALUES ('x',${one},${other})`
      );
      expect((await mySpaces.run(ctx, {}))['spaces']).toHaveLength(1);
      expect((await mySpaceUsers.run(ctx, {}))['spaces_users']).toMatchObject([
        { user_id: GUEST },
      ]);
    } finally {
      await db.disconnect();
    }
  }
);
