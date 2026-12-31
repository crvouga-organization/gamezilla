import { describe, expect, test } from 'bun:test';
import { createEmulatesPostgresTestClient } from '@platform/db-schema-postgres-server/emulates-postgres-test-client';
import { reconcilePostgresSchema } from '@platform/db-schema-postgres-shared/reconcile-postgres-schema';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { retypeSql, type Sql } from '@platform/sql-shared/sql';
import type { MutationEnv } from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryCtx,
  QueryTables,
} from '@platform/sync-engine-shared/queries-types';
import { topicsFromWriteCapture } from '@platform/sync-engine-shared/topic-map';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import {
  openConformanceDb,
  uniqueTables,
} from '@product/permissions-shared/world';
import { SPACE_TABLES } from '@product/space-server-harness/space-tables';
import { serverSpaceByLink } from '@product/spaces-server/prefetch-space-memberships';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';
import { joinSpaceMutation } from '@product/spaces-shared/join-space-mutation';
import { leaveSpaceMutation } from '@product/spaces-shared/leave-space-mutation';
import { mySpaceUsers } from '@product/spaces-shared/my-space-users-query';
import { mySpaces } from '@product/spaces-shared/my-spaces-query';
import { spaceByLink } from '@product/spaces-shared/space-queries';
import { renameSpaceMutation } from '@product/spaces-shared/space-settings-mutations';
import { startSpaceMutation } from '@product/spaces-shared/start-space-mutation';
import { stopSpaceMutation } from '@product/spaces-shared/stop-space-mutation';
import { SPACES_TOPIC_MAP } from '@product/spaces-shared/topic-map';

const NOW = '2026-12-28T08:00:00.000Z';
const SPACE = 'the-trip';

const HOST = 'hana';
const GUEST = 'gus';
const FRIEND_OF_HOST = 'hal';
const FRIEND_OF_GUEST = 'fay';
const FORMER_FRIEND = 'rex';
const EVERYBODY = [HOST, GUEST, FRIEND_OF_HOST, FRIEND_OF_GUEST, FORMER_FRIEND];

async function serverDatabase(): Promise<SqlClient> {
  const { sqlClient } =
    await createEmulatesPostgresTestClient('friends_in_spaces');
  await reconcilePostgresSchema(
    sqlClient,
    registerTables(uniqueTables(SPACE_TABLES)),
    sqlClient.dbScope
  );
  return sqlClient;
}

const DATABASES = {
  'on the server': serverDatabase,
  'on a device': () => openConformanceDb(SPACE_TABLES),
};

function envFor(person: string): MutationEnv {
  let ids = 0;
  return {
    actorId: person,
    deviceId: `${person}-device`,
    accountId: person,
    isAnon: false,
    now: () => new Date(NOW),
    serverNow: () => new Date(NOW),
    createId: () => `${person}-${String((ids += 1))}`,
    contentRules: { checkWrite: () => ({ allowed: true }) },
  };
}

async function befriend(
  db: SqlClient,
  pair: readonly [string, string],
  endedAt: string | null
): Promise<void> {
  const [low = '', high = ''] = pair.toSorted();
  await db.run(sql`
    INSERT INTO friends_friendships (
      id, user_low, user_high, created_at, updated_at, deleted_at
    ) VALUES (${`${low}-${high}`}, ${low}, ${high}, ${NOW}, ${NOW}, ${endedAt})
  `);
}

type Command<A> = {
  readonly run: (
    ctx: {
      readonly tx: ReturnType<typeof wrapMutationDb>['tx'];
      readonly env: MutationEnv;
    },
    args: A
  ) => Promise<unknown>;
};

type Question<P> = {
  readonly run: (ctx: QueryCtx, params: P) => Promise<QueryTables>;
};

async function openWorld(openDatabase: () => Promise<SqlClient>) {
  const db = await openDatabase();
  await befriend(db, [HOST, FRIEND_OF_HOST], null);
  await befriend(db, [GUEST, FRIEND_OF_GUEST], null);
  await befriend(db, [HOST, FORMER_FRIEND], NOW);
  await befriend(db, [GUEST, FORMER_FRIEND], NOW);

  const toldWhen = async <A>(
    person: string,
    command: Command<A>,
    args: A
  ): Promise<readonly string[]> => {
    const env = envFor(person);
    const { tx, getCapture } = wrapMutationDb(db, env);
    await command.run({ tx, env }, args);
    return topicsFromWriteCapture({
      topicMap: SPACES_TOPIC_MAP,
      capture: getCapture(),
      ctx: env,
      db,
    });
  };

  const rowsFor = async <P>(
    viewer: string,
    question: Question<P>,
    params: P
  ): Promise<readonly Readonly<Record<string, unknown>>[]> => {
    const tables = await question.run(
      {
        db: {
          query: (statement: Sql<unknown>) =>
            db.query(retypeSql<Record<string, unknown>>(statement)),
        },
        env: { ...envFor(viewer), accountId: viewer },
      },
      params
    );
    return Object.values(tables).flat();
  };

  await toldWhen(HOST, startSpaceMutation, { spaceId: SPACE });
  return {
    db,
    toldWhen,
    rowsFor,
    spacesOf: async (viewer: string) =>
      (await rowsFor(viewer, mySpaces, {})).map(({ id }) => id),
    seatsSeenBy: async (viewer: string) =>
      (await rowsFor(viewer, mySpaceUsers, {})).map((seat) => ({
        person: seat['user_id'],
        isIn: Boolean(seat['joined']) && seat['deleted_at'] === null,
      })),
  };
}

const to = (...people: readonly string[]): readonly string[] =>
  [`room:${SPACE}`, ...people.map((person) => `user:${person}`)].toSorted();

const IN_SPACE = { spaceId: SPACE };
const TO_BE_GUEST = { spaceId: SPACE, userId: GUEST };
const NEW_NAME = { spaceId: SPACE, title: 'Night train' };

describe.each(Object.entries(DATABASES))('%s', (_, openDatabase) => {
  test('friends hear when a person comes into the space of somebody else and when they leave it', async () => {
    const { toldWhen } = await openWorld(openDatabase);
    expect(await toldWhen(GUEST, joinSpaceMutation, IN_SPACE)).toEqual(
      to(GUEST, FRIEND_OF_GUEST)
    );
    expect(await toldWhen(GUEST, leaveSpaceMutation, IN_SPACE)).toEqual(
      to(GUEST, FRIEND_OF_GUEST)
    );
  });

  test('friends see the space a person came into, and that they left it', async () => {
    const { toldWhen, spacesOf, seatsSeenBy } = await openWorld(openDatabase);
    expect(await spacesOf(FRIEND_OF_GUEST)).toEqual([]);
    await toldWhen(GUEST, joinSpaceMutation, IN_SPACE);
    expect(await spacesOf(FRIEND_OF_GUEST)).toEqual([SPACE]);
    expect(await seatsSeenBy(FRIEND_OF_GUEST)).toEqual([
      { person: GUEST, isIn: true },
    ]);
    await toldWhen(GUEST, leaveSpaceMutation, IN_SPACE);
    expect(await seatsSeenBy(FRIEND_OF_GUEST)).toEqual([
      { person: GUEST, isIn: false },
    ]);
  });

  test('being added to a space is between the host and the person until they come in', async () => {
    const { toldWhen, spacesOf, seatsSeenBy } = await openWorld(openDatabase);
    expect(await toldWhen(HOST, addSpaceUserMutation, TO_BE_GUEST)).toEqual(
      to(GUEST)
    );
    expect(await toldWhen(HOST, renameSpaceMutation, NEW_NAME)).toEqual(
      to(HOST, GUEST, FRIEND_OF_HOST)
    );
    expect(await spacesOf(FRIEND_OF_GUEST)).toEqual([]);
    expect(await seatsSeenBy(FRIEND_OF_GUEST)).toEqual([]);
    expect(await toldWhen(GUEST, joinSpaceMutation, IN_SPACE)).toEqual(
      to(GUEST, FRIEND_OF_GUEST)
    );
    expect(await spacesOf(FRIEND_OF_GUEST)).toEqual([SPACE]);
  });

  test('everybody whose lobby may list the space hears its new name and its end', async () => {
    const { toldWhen } = await openWorld(openDatabase);
    await toldWhen(GUEST, joinSpaceMutation, IN_SPACE);
    const everybody = to(HOST, GUEST, FRIEND_OF_HOST, FRIEND_OF_GUEST);
    expect(await toldWhen(HOST, renameSpaceMutation, NEW_NAME)).toEqual(
      everybody
    );
    expect(await toldWhen(HOST, stopSpaceMutation, IN_SPACE)).toEqual(
      everybody
    );
  });
});

describe.each(Object.entries(DATABASES))('%s', (_, openDatabase) => {
  // regression: a-former-friend-received-new-spaces
  test('a former friend learns nothing about the spaces of a person', async () => {
    const { db, toldWhen, spacesOf, seatsSeenBy, rowsFor } =
      await openWorld(openDatabase);
    await toldWhen(GUEST, joinSpaceMutation, IN_SPACE);
    await db.run(sql`UPDATE spaces SET visibility = ${'private'}`);
    expect(await spacesOf(FORMER_FRIEND)).toEqual([]);
    expect(await seatsSeenBy(FORMER_FRIEND)).toEqual([]);
    expect(await rowsFor(FORMER_FRIEND, spaceByLink, IN_SPACE)).toEqual([]);
  });

  test('the server answers a link with the space the device would read', async () => {
    const { db, toldWhen, rowsFor } = await openWorld(openDatabase);
    const agrees = async () => {
      for (const viewer of [...EVERYBODY, 'stranger']) {
        const answer = await rowsFor(viewer, serverSpaceByLink, IN_SPACE);
        expect(answer).toEqual(await rowsFor(viewer, spaceByLink, IN_SPACE));
      }
    };
    await agrees();
    await toldWhen(HOST, addSpaceUserMutation, TO_BE_GUEST);
    await db.run(sql`UPDATE spaces SET visibility = ${'private'}`);
    await agrees();
    await toldWhen(GUEST, joinSpaceMutation, IN_SPACE);
    await agrees();
    await toldWhen(GUEST, leaveSpaceMutation, IN_SPACE);
    await agrees();
  });

  test('open spaces come first, then those that ended last', async () => {
    const { db, spacesOf } = await openWorld(openDatabase);
    const ended = { long: '01', a: '05', recently: '27' };
    for (const [id, day] of Object.entries(ended)) {
      const at = `2026-12-${day}T08:00:00.000Z`;
      await db.run(sql`
        INSERT INTO spaces (id, host_member_id, created_at, stopped_at, ended_at)
        VALUES (${id}, ${HOST}, ${NOW}, ${at}, ${at})
      `);
    }
    expect(await spacesOf(HOST)).toEqual([SPACE, 'recently', 'a', 'long']);
  });
});
