import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { createSqlWatchRegistry } from '@platform/sync-engine-client/shared-watch-registry';
import { writeOutcomeReads } from '@platform/sync-engine-client/write-outcome-reads';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { INITIAL_SYNC_STATUS } from '@platform/sync-engine-snapshots-client/sync-status';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACES_TABLES } from '@product/spaces-shared/tables';
import { flush } from 'solid-js';
import { syncEngineDouble } from './sync-engine-double';

type Row = Record<string, unknown>;

export type ReadOrder = 'oldest first' | 'newest first';

export const SPACE = '5bace000-0000-4000-8000-000000000041';
export const HOST = '5a1e0000-0000-4000-8000-000000000041';
export const HOST_ACCOUNT = '5a1e0000-0000-4000-8000-000000000043';
export const GUEST = '5a1e0000-0000-4000-8000-000000000042';
export const DEVICE = 'dedede00-0000-4000-8000-000000000041';

const AT = '2026-12-28T22:00:00.000Z';
const JOIN = 'a0a0a000-0000-4000-8000-000000000041';
const MOST_TURNS = 60;

const nextTurn = () => new Promise<void>((done) => setImmediate(done));

function readsHeldBack(db: SqlClient) {
  const waiting: (() => void)[] = [];
  return {
    waiting,
    db: {
      ...syncEngineDouble().db,
      query: async <T extends Row>(query: Sql<T>): Promise<T[]> => {
        const rows = await db.query(query);
        await new Promise<void>((answer) => waiting.push(answer));
        return rows;
      },
    },
  };
}

async function openDatabase(): Promise<SqlClient> {
  const db = await openConformanceDb(SPACES_TABLES);
  await ensureFrameworkSchema(db);
  await db.run(sql`
    INSERT INTO spaces (id, title, visibility, host_member_id,
      host_account_id, created_at, updated_at)
    VALUES (${SPACE}, ${'Friday game night'}, ${'public'}, ${HOST},
      ${HOST_ACCOUNT}, ${AT}, ${AT})
  `);
  return db;
}

async function storeSeat(db: SqlClient, person: string): Promise<void> {
  await db.run(sql`
    INSERT INTO spaces_users (id, space_id, user_id, joined,
      participation_revision, created_at, updated_at)
    VALUES (${`${SPACE}:${person}`}, ${SPACE}, ${person}, ${true}, ${1}, ${AT},
      ${AT})
  `);
  await db.run(sql`
    INSERT INTO spaces_open_sessions (id, space_id, device_id, opened_at,
      participation_revision, created_at, updated_at)
    VALUES (${`${DEVICE}:${SPACE}`}, ${SPACE}, ${DEVICE}, ${AT}, ${1}, ${AT},
      ${AT})
  `);
}

async function storeJoin(db: SqlClient): Promise<void> {
  await db.run(sql`
    INSERT INTO sync_engine_mutations (id, name, args, client_id, seq,
      created_at, updated_at)
    VALUES (${JOIN}, ${'joinSpace'}, ${JSON.stringify({ spaceId: SPACE })},
      ${DEVICE}, ${1}, ${AT}, ${AT})
  `);
}

const SEAT_TABLES = ['spaces_users', 'spaces_open_sessions'];

type TableBus = ReturnType<typeof createTableChangeBus>;

function deviceWrites(stored: SqlClient, bus: TableBus) {
  const endJoin = () =>
    stored.run(sql`
      UPDATE sync_engine_mutations SET deleted_at = ${AT} WHERE id = ${JOIN}
    `);
  return {
    holdsSeat: async (person: string): Promise<void> => {
      await storeSeat(stored, person);
      bus.emit(SEAT_TABLES);
    },
    sendsJoin: async (person: string): Promise<void> => {
      await storeSeat(stored, person);
      await storeJoin(stored);
      bus.emit([...SEAT_TABLES, 'sync_engine_mutations']);
    },
    joinIsAnswered: async (): Promise<void> => {
      await endJoin();
      bus.emit(['sync_engine_mutations']);
    },
    joinIsRefused: async (): Promise<void> => {
      await endJoin();
      await stored.run(sql`
        INSERT INTO sync_engine_write_rejections (id, mutation_id, client_id,
          code, message, acknowledged, created_at, updated_at)
        VALUES (${`${JOIN}:refused`}, ${JOIN}, ${DEVICE}, ${'SPACE_STOPPED'},
          ${'This space has stopped.'}, ${0}, ${AT}, ${AT})
      `);
      bus.emit(['sync_engine_mutations', 'sync_engine_write_rejections']);
    },
    refusedSeatIsUndone: async (): Promise<void> => {
      await stored.run(sql`DELETE FROM spaces_open_sessions`);
      await stored.run(sql`DELETE FROM spaces_users`);
      bus.emit(SEAT_TABLES);
    },
  };
}

export async function openGuestDevice(order: ReadOrder = 'oldest first') {
  const stored = await openDatabase();
  const { waiting, db } = readsHeldBack(stored);
  const bus = createTableChangeBus();
  const { clock, timers } = createHarnessClock();
  const { watch } = createSqlWatchRegistry({
    db,
    bus,
    timers,
    scheduleNotify: undefined,
  });
  const { mutationFeedback } = writeOutcomeReads({
    db,
    watch,
    clientId: () => DEVICE,
    registry: {},
  });
  const engine = syncEngineDouble({
    db,
    watch,
    mutationFeedback,
    status: {
      getSnapshot: () => ({ ...INITIAL_SYNC_STATUS, online: true }),
      subscribe: () => () => undefined,
    },
  });
  const answerReads = async (): Promise<void> => {
    for (let turn = 0; turn < MOST_TURNS; turn += 1) {
      await nextTurn();
      (order === 'oldest first' ? waiting.shift() : waiting.pop())?.();
      await nextTurn();
      flush();
    }
  };
  return { clock, timers, engine, answerReads, ...deviceWrites(stored, bus) };
}
