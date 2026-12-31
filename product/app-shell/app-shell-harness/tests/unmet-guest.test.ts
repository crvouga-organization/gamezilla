import { expect, test } from 'bun:test';
import { boundedWalk } from '@platform/async-shared/bounded-iteration';
import {
  type CellOf,
  openFilledTables,
} from '@platform/db-schema-sqlite-harness/filled-tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { resolveQueryStubParams } from '@platform/sync-engine-shared/define-query';
import { concernsOnlyOwner } from '@platform/sync-engine-shared/owner-changes';
import {
  isResultQuery,
  type QueryDef,
} from '@platform/sync-engine-shared/queries-types';
import { localQueryDb } from '@platform/sync-engine-snapshots-client/local-scope-hash';
import { APP_QUERIES } from '@product/app-shell-shared/app-queries';
import { appSchema } from '@product/app-shell-shared/app-schema';
import { APP } from '@product/app-shell-shared/app-subs';
import { bundledDocumentId } from '@product/game-puzzle-shared/bundled-content';

const MAY_WAIT_ON_THE_DEVICE = [
  'appendPuzzleInteraction',
  'changePuzzleAttempt',
  'choosePuzzleContinuation',
  'closeEndedOpenSessions',
  'closeStoppedOpenSessions',
  'completeGameLesson',
  'consumeQuota',
  'createSpace',
  'endSpace',
  'ensureDevice',
  'ensureProfile',
  'leaveSpace',
  'markSpaceJoinAnnounced',
  'noteGameSessionSeats',
  'patchAvatar',
  'ratePuzzleAttempt',
  'renameSpace',
  'resetGameLessonProgress',
  'restartPuzzleAttempt',
  'savePuzzleFeedSettings',
  'startPuzzleAttempt',
  'startSpace',
  'stopSpace',
  'updatePrivacySettings',
  'updateProfileDetails',
];

type Rows = 'open' | 'finished';

const ROW_KINDS: readonly Rows[] = ['open', 'finished'];
const YESTERDAY = '2026-01-01T00:00:00.000Z';
const ALWAYS_SET = new Set(['created_at', 'updated_at']);
const SOMEONE_ELSE = '-blocked';
const PACK_IN_THE_APP = bundledDocumentId('game', 'pack');

const PLAIN_CELLS: Readonly<Record<string, string | number>> = {
  json: '{}',
  integer: 1,
  real: 1,
  numeric: 1,
  blob: 1,
};

function cellsOf(owner: string, rows: Rows): CellOf {
  return (column, type) => {
    const isFinished = rows === 'finished' && column !== 'deleted_at';
    if (type === 'timestamp' || type === 'date')
      return isFinished || ALWAYS_SET.has(column) ? YESTERDAY : null;
    if (type === 'boolean') return isFinished ? 1 : 0;
    return PLAIN_CELLS[type] ?? owner;
  };
}

async function blockingSomeoneElse(db: SqlClient): Promise<SqlClient> {
  await db.run(
    sql<void>`UPDATE friends_blocks SET blocked_id = blocker_id || ${SOMEONE_ELSE} WHERE blocker_id = blocked_id`
  );
  return db;
}

type HeldQuery = { readonly query: QueryDef; readonly params: unknown };

async function heldWithoutTheServer(): Promise<readonly HeldQuery[]> {
  const held: HeldQuery[] = [];
  for (const query of Object.values(APP_QUERIES)) {
    if (isResultQuery(query)) continue;
    if (query.changesWith !== 'owner' && query.heldByNewOwner !== true)
      continue;
    held.push({ query, params: await resolveQueryStubParams(query) });
  }
  return held;
}

function stringsIn(params: unknown): readonly string[] {
  const found: string[] = [];
  const walk = boundedWalk(
    [params],
    (value) =>
      typeof value === 'object' && value !== null ? Object.values(value) : [],
    (value) => {
      if (typeof value === 'string') found.push(value);
    },
    10_000
  );
  expect(walk.complete).toBe(true);
  return found;
}

async function rowsFor(
  db: SqlClient,
  { query, params }: HeldQuery,
  person: string
): Promise<number> {
  const tables = await query.run(
    {
      db: localQueryDb(db),
      env: {
        actorId: person,
        deviceId: person,
        accountId: person,
        isAnon: true,
        now: () => new Date(YESTERDAY),
      },
    },
    params
  );
  return Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
}

test('a server full of other people has nothing for an account it never met', async () => {
  const held = await heldWithoutTheServer();
  const owners = [
    ...new Set([
      PACK_IN_THE_APP,
      ...held.flatMap(({ params }) => stringsIn(params)),
    ]),
  ].filter((owner) => owner.length > 0);
  const servers = await Promise.all(
    ROW_KINDS.map(async (rows) =>
      blockingSomeoneElse(
        await openFilledTables(
          appSchema,
          owners.map((owner) => cellsOf(owner, rows))
        )
      )
    )
  );
  const seen: Record<'byStranger' | 'byNobody', string[]> = {
    byStranger: [],
    byNobody: [],
  };
  for (const item of held) {
    let byOwners = 0;
    for (const server of servers) {
      if ((await rowsFor(server, item, 'an-unmet-guest')) > 0)
        seen.byStranger.push(item.query.name);
      for (const owner of owners)
        byOwners += await rowsFor(server, item, owner);
    }
    if (byOwners === 0) seen.byNobody.push(item.query.name);
  }
  expect(held.length).toBeGreaterThan(0);
  expect(seen).toEqual({ byStranger: [], byNobody: [] });
});

test('only these changes may wait on the device of a guest nobody has met', async () => {
  const mutations = Object.values(await APP.mutations());
  expect(
    mutations
      .filter(concernsOnlyOwner)
      .map(({ name }) => name)
      .toSorted()
  ).toEqual(MAY_WAIT_ON_THE_DEVICE);
});
