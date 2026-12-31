import { expect, test } from 'bun:test';
import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import { assertProperty } from '@platform/property-shared/assert-property';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import {
  applyFullMerge,
  applyRowImages,
} from '@platform/sync-engine-client/merge';
import { createTableChangeSqlClient } from '@platform/sync-engine-client/table-change-sql-client';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';
import { createTableChangeBus } from '@platform/sync-engine-snapshots-client/table-change-bus';
import fc from 'fast-check';

const people = defineTable({
  domain: 'crew',
  name: 'crew_people',
  columns: { nickname: 'text', motto: 'text' },
  uniqueIndexes: ['nickname'],
});

const blocks = defineTable({
  domain: 'crew',
  name: 'crew_blocks',
  columns: { blocker: 'text', blocked: 'text' },
  uniqueIndexes: [['blocker', 'blocked']],
});

const NOW = '2026-12-17T10:00:01.000Z';

type BlockArgs = {
  readonly id: string;
  readonly blocker: string;
  readonly blocked: string;
};

function isBlockArgs(value: unknown): value is BlockArgs {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'blocker' in value &&
    'blocked' in value
  );
}

const block = defineMutation({
  name: 'block',
  args: {
    '~standard': {
      version: 1 as const,
      vendor: 'keys-change-hands',
      validate: (value: unknown) =>
        isBlockArgs(value)
          ? { value }
          : { issues: [{ message: 'somebody and somebody else are needed' }] },
    },
  },
  async run({ tx }, { id, blocker, blocked }: BlockArgs) {
    await tx.run(sql`
      INSERT INTO crew_blocks (id, blocker, blocked, created_at, deleted_at)
      VALUES (${id}, ${blocker}, ${blocked}, ${NOW}, ${null})
      ON CONFLICT (blocker, blocked) DO UPDATE SET deleted_at = NULL
    `);
  },
});

type Phone = Awaited<ReturnType<typeof openPhone>>;

async function openPhone(registry: MutationRegistry = {}) {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(db, registerTables([people, blocks]));
  const bus = createTableChangeBus();
  const changes: string[] = [];
  bus.subscribe((tables) => changes.push(...tables));
  let id = 0;
  const env = {
    actorId: 'alice',
    accountId: 'alice',
    deviceId: 'phone',
    isAnon: false,
    now: () => new Date(NOW),
    createId: () => `id-${++id}`,
  };
  const deps = {
    db: createTableChangeSqlClient(db, bus),
    bus,
    clientId: 'phone',
    registry,
    env,
  };
  return { db, deps, changes, answers: { next: 0 } };
}

const person = (id: string, nickname: string | null): QueryRow => ({
  id,
  nickname,
  created_at: NOW,
  updated_at: NOW,
  deleted_at: null,
});

function answer(
  { deps, answers }: Phone,
  tables: Readonly<Record<string, readonly QueryRow[]>>
) {
  answers.next += 1;
  return applyFullMerge(deps, {
    scopeHash: `question-${answers.next}`,
    checkpoint: `2026-12-17T10:00:${String(answers.next).padStart(2, '0')}.000Z`,
    hash: `hash-${answers.next}`,
    tables,
  });
}

async function namesOn({ db }: Phone): Promise<ReadonlyMap<string, unknown>> {
  const rows = await db.query(
    sql<{ id: string; nickname: string | null }>`
      SELECT id, nickname FROM crew_people ORDER BY id
    `
  );
  return new Map(rows.map(({ id, nickname }) => [id, nickname]));
}

async function blockIdsOn({ db }: Phone): Promise<readonly string[]> {
  const rows = await db.query(
    sql<{ id: string }>`SELECT id FROM crew_blocks ORDER BY id`
  );
  return rows.map(({ id }) => id);
}

// regression: a-row-under-another-id-stops-the-sync
test('the row everybody else knows replaces the one this app made up', async () => {
  const phone = await openPhone();
  await phone.db.run(sql`
    INSERT INTO crew_blocks (id, blocker, blocked) VALUES ('mine', 'alice', 'bob')
  `);
  const row = {
    id: 'theirs',
    blocker: 'alice',
    blocked: 'bob',
    created_at: NOW,
    deleted_at: null,
  };

  expect(await answer(phone, { crew_blocks: [row] })).toBe('applied');

  expect(await blockIdsOn(phone)).toEqual(['theirs']);
  expect(phone.changes).toContain('crew_blocks');
  await phone.db.disconnect();
});

test('a save still on its way counts for the row everybody else knows', async () => {
  const phone = await openPhone({ block });
  const args = { id: 'mine', blocker: 'alice', blocked: 'bob' };
  await phone.db.run(sql`
    INSERT INTO sync_engine_mutations (id, client_id, name, args, seq, created_at)
    VALUES ('save', 'phone', 'block', ${JSON.stringify(args)}, 1, ${NOW})
  `);
  await phone.db.run(sql`
    INSERT INTO crew_blocks (id, blocker, blocked) VALUES ('mine', 'alice', 'bob')
  `);
  const ended = {
    id: 'theirs',
    blocker: 'alice',
    blocked: 'bob',
    created_at: NOW,
    deleted_at: NOW,
  };

  expect(await answer(phone, { crew_blocks: [ended] })).toBe('applied');

  expect(
    await phone.db.query(
      sql<{
        id: string;
        deleted_at: string | null;
      }>`SELECT id, deleted_at FROM crew_blocks`
    )
  ).toEqual([{ id: 'theirs', deleted_at: null }]);
  await phone.db.disconnect();
});

test.each([
  ['the new owner first', ['bob', 'alice']],
  ['the old owner first', ['alice', 'bob']],
])('a nickname handed on arrives with both people (%s)', async (_, order) => {
  const phone = await openPhone();
  await answer(phone, {
    crew_people: [
      { ...person('alice', 'ace'), motto: 'never late' },
      { ...person('bob', 'bee'), motto: 'often late' },
    ],
  });
  const now = new Map([
    ['alice', person('alice', 'queen')],
    ['bob', person('bob', 'ace')],
  ]);

  expect(
    await answer(phone, {
      crew_people: order.map((id) => now.get(id) ?? person(id, null)),
    })
  ).toBe('applied');

  expect(await namesOn(phone)).toEqual(
    new Map([
      ['alice', 'queen'],
      ['bob', 'ace'],
    ])
  );
  expect(
    await phone.db.query(
      sql<{
        motto: string;
      }>`SELECT motto FROM crew_people ORDER BY id`
    )
  ).toEqual([{ motto: 'never late' }, { motto: 'often late' }]);
  await phone.db.disconnect();
});

test('somebody whose nickname went to another person is forgotten until they are read again', async () => {
  const phone = await openPhone();
  await answer(phone, {
    crew_people: [person('alice', 'ace'), person('cleo', 'sea')],
  });

  expect(await answer(phone, { crew_people: [person('bob', 'ace')] })).toBe(
    'applied'
  );

  expect(await namesOn(phone)).toEqual(
    new Map([
      ['bob', 'ace'],
      ['cleo', 'sea'],
    ])
  );
  await phone.db.disconnect();
});

test('a pushed row takes a nickname over as well', async () => {
  const phone = await openPhone();
  await answer(phone, {
    crew_people: [person('alice', 'ace'), person('bob', 'bee')],
  });

  expect(
    await applyRowImages(phone.deps, {
      crew_people: [
        { ...person('bob', 'ace'), motto: null },
        { ...person('alice', 'bee'), motto: null },
      ],
    })
  ).toBe('applied');

  expect(await namesOn(phone)).toEqual(
    new Map([
      ['alice', 'bee'],
      ['bob', 'ace'],
    ])
  );
  await phone.db.disconnect();
});

test('people without a nickname never displace each other', async () => {
  const phone = await openPhone();
  await answer(phone, { crew_people: [person('alice', null)] });
  await answer(phone, { crew_people: [person('bob', null)] });

  expect([...(await namesOn(phone)).keys()]).toEqual(['alice', 'bob']);
  await phone.db.disconnect();
});

const NAMES = ['ace', 'bee', 'sea', 'dee', null] as const;
const PEOPLE = ['alice', 'bob', 'cleo', 'dan', 'eve', 'fay'] as const;

const handOver = fc.record({
  names: fc.shuffledSubarray([...NAMES, null, null, null], {
    minLength: PEOPLE.length,
    maxLength: PEOPLE.length,
  }),
  told: fc.shuffledSubarray([...PEOPLE], { minLength: 1 }),
  pushed: fc.boolean(),
});

type Names = Map<string, string | null>;

function hearing(
  known: Names,
  told: readonly string[],
  truth: ReadonlyMap<string, string | null>
): Names {
  const nameOf = (id: string) => truth.get(id) ?? null;
  const taken = new Set(told.map(nameOf));
  const kept = [...known].filter(
    ([, name]) => name === null || !taken.has(name)
  );
  const heard = told.map((id) => [id, nameOf(id)] as const);
  return new Map([...new Map([...kept, ...heard])].sort());
}

test('whatever is handed on, an app holds what it was told last', async () => {
  await assertProperty(
    'every answer is kept in full and nobody else keeps a name it gave away',
    fc.asyncProperty(
      fc.array(handOver, { minLength: 1, maxLength: 8 }),
      async (rounds) => {
        const phone = await openPhone();
        let expected: Names = new Map();
        for (const { names, told, pushed } of rounds) {
          const truth = new Map(
            PEOPLE.map((id, index) => [id, names[index] ?? null])
          );
          const rows = told.map((id) => ({
            ...person(id, truth.get(id) ?? null),
            motto: null,
          }));
          const outcome = pushed
            ? await applyRowImages(phone.deps, { crew_people: rows })
            : await answer(phone, { crew_people: rows });
          expect(outcome).toBe('applied');
          expected = hearing(expected, told, truth);
          expect(await namesOn(phone)).toEqual(expected);
        }
        await phone.db.disconnect();
      }
    )
  );
});
