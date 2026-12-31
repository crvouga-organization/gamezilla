import { describe, expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { createLocalSyncEngine } from '@platform/sync-engine-client/create-local-sync-engine';
import { createMutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { hashQueryTables } from '@platform/sync-engine-shared/canonical';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import {
  defineQuery,
  resolveQueryHydrates,
} from '@platform/sync-engine-shared/define-query';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { createPhone, type EngineOptions, settle } from './alices-phone';
import { createDeskLink } from './desk-link';

const LONG_AGO = '2026-12-01T00:00:00.000Z';

const seats = defineTable({
  domain: 'crew',
  name: 'crew_seats',
  columns: { owner_id: 'text', game: 'text' },
});

const mySeats = defineQuery({
  name: 'mySeats',
  changesWith: 'owner',
  run: async ({ db, env }) => ({
    crew_seats: await db.query(sql<QueryRow>`
      SELECT * FROM crew_seats
      WHERE owner_id = ${env.actorId} AND deleted_at IS NULL ORDER BY id
    `),
  }),
});

type Seating = { readonly people: readonly string[]; readonly game: string };

function isSeating(value: unknown): value is Seating {
  return typeof value === 'object' && value !== null && 'people' in value;
}

const seatPeople = defineMutation({
  name: 'seatPeople',
  args: {
    '~standard': {
      version: 1 as const,
      vendor: 'refused-rows',
      validate: (value: unknown) =>
        isSeating(value)
          ? { value }
          : { issues: [{ message: 'people are needed' }] },
    },
  },
  async run({ tx, env }, { people, game }: Seating) {
    const now = env.now().toISOString();
    for (const person of people)
      await tx.run(sql`
        INSERT INTO crew_seats (id, owner_id, game, created_at, updated_at, deleted_at)
        VALUES (${`seat-of-${person}`}, ${person}, ${game}, ${now}, ${now}, ${null})
        ON CONFLICT (id) DO UPDATE SET game = excluded.game, updated_at = excluded.updated_at
      `);
  },
});

const registry: MutationRegistry = { seatPeople };

const seatOf = (person: string, game: string): QueryRow => ({
  id: `seat-of-${person}`,
  owner_id: person,
  game,
  created_at: LONG_AGO,
  updated_at: LONG_AGO,
  deleted_at: null,
});

function crewServer(answers: { refuses: boolean }, now: () => number) {
  const stored = new Map([['seat-of-alice', seatOf('alice', 'chess')]]);
  const postQueries: EngineOptions['postQueries'] = async (requests) =>
    requests.map(({ lastHash }) => {
      const mine = [...stored.values()].filter(
        (row) => row['owner_id'] === 'alice'
      );
      const tables = { crew_seats: mine };
      const hash = hashQueryTables(tables);
      return hash === lastHash
        ? { status: 'not_modified' }
        : { status: 'ok', checkpoint: hash, hash, tables };
    });
  const postMutations: EngineOptions['postMutations'] = async (rows) => ({
    ok: true,
    serverTimeMs: now(),
    ackSeq: rows.at(-1)?.seq ?? 0,
    verdicts: rows.map(({ id }) =>
      answers.refuses
        ? {
            mutationId: id,
            status: 'rejected' as const,
            code: 'TOO_LATE',
            message: 'The game has moved on.',
          }
        : { mutationId: id, status: 'applied' as const }
    ),
  });
  return { postQueries, postMutations };
}

async function seatsShown(db: SqlClient): Promise<readonly string[]> {
  const rows = await db.query(sql<{ id: string; game: string }>`
    SELECT id, game FROM crew_seats WHERE deleted_at IS NULL ORDER BY id
  `);
  return rows.map(({ id, game }) => `${id}: ${game}`);
}

async function unconfirmed(db: SqlClient): Promise<number> {
  const [row] = await db.query(sql<{ count: number }>`
    SELECT COUNT(*) AS count FROM sync_engine_optimistic_peer_rows
    WHERE deleted_at IS NULL
  `);
  return Number(row?.count);
}

type Line = 'a live connection' | 'no live connection';

function pushOver(line: Line): Pick<EngineOptions, 'push'> {
  if (line === 'no live connection') return {};
  const link = createDeskLink({
    numberOf: () => '0',
    answersLooks: true,
    returnWithinMs: 0,
  });
  link.open();
  return {
    push: {
      queryRegistry: { mySeats },
      createPubSub: () => link.pubsub,
      getChannelsCtx: () => ({ actorId: 'alice' }),
      rowImageFanout: true,
      defaultEntryChannel: () => ['user:alice'],
    },
  };
}

async function openPhone(line: Line, answers: { refuses: boolean }) {
  await resolveQueryHydrates(mySeats);
  const { db, clock, env, options } = await createPhone(
    '2026-12-17T10:00:00.000Z'
  );
  const errors: unknown[] = [];
  const engine = await createLocalSyncEngine({
    ...options,
    ...crewServer(answers, clock.now),
    ...pushOver(line),
    localSchema: {
      domainSchema: registerTables([seats]),
      cacheTableNames: ['crew_seats'],
    },
    mutationRegistry: registry,
    queryRegistry: { mySeats },
    sessionQueries: [{ name: 'mySeats', params: {} }],
  });
  engine.status.subscribe(({ lastError }) => {
    if (lastError !== null) errors.push(lastError);
  });
  await engine.connect();
  await settle();
  const client = createMutationClient({
    db: engine.db,
    registry,
    env,
    ids: { clientId: 'phone' },
    connectivity: { isOnline: () => true },
    createId: env.createId,
    onQueued: () => engine.wakeUploads(),
  });

  return {
    errors,
    seat: async (people: readonly string[], game: string) => {
      await client.mutate(seatPeople, { people, game });
      await settle();
      clock.advance(1_000);
      await settle();
    },
    seatsShown: () => seatsShown(db),
    unconfirmed: () => unconfirmed(db),
    close: async () => {
      await engine.disconnect();
      await db.disconnect();
    },
  };
}

describe.each<Line>(['a live connection', 'no live connection'])(
  'what a refused change wrote on a device with %s',
  (line) => {
    test('is gone from what an open question shows and from everything else', async () => {
      const phone = await openPhone(line, { refuses: true });
      await phone.seat(['alice', 'bob'], 'go');

      expect(await phone.seatsShown()).toEqual(['seat-of-alice: chess']);
      expect(await phone.unconfirmed()).toBe(0);
      expect(phone.errors).toEqual([]);
      await phone.close();
    });

    // regression: a-refused-change-left-rows-behind
    test('is gone when no open question looks at it', async () => {
      const phone = await openPhone(line, { refuses: true });
      await phone.seat(['bob', 'carol'], 'go');

      expect(await phone.seatsShown()).toEqual(['seat-of-alice: chess']);
      expect(await phone.unconfirmed()).toBe(0);
      await phone.close();
    });

    test('stays when the change was accepted', async () => {
      const phone = await openPhone(line, { refuses: false });
      await phone.seat(['bob'], 'go');

      expect(await phone.seatsShown()).toEqual([
        'seat-of-alice: chess',
        'seat-of-bob: go',
      ]);
      expect(await phone.unconfirmed()).toBe(0);
      await phone.close();
    });
  }
);
