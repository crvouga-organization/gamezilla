import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import { reconcileSqliteSchema } from '@platform/db-schema-sqlite-shared/reconcile-sqlite-schema';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { SqlClientImplEmulatesSqlite } from '@platform/sql-client-sqlite-shared/impl-emulates-sqlite';
import sql from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import type { ReplicatedMutationInput } from '@platform/sync-engine-shared/mutations-types';
import { ensureFrameworkSchema } from '@platform/sync-engine-snapshots-client/local-schema';

export const MARK_WAITS_MS = 300_000;
export const NOTE_WAITS_MS = 2_000;
export const LAST_MARK = 10;

const tallyMarks = defineTable({
  domain: 'tally',
  name: 'tally_marks',
  columns: { after_id: 'text', points: 'integer' },
});

export type Mark = {
  readonly id: string;
  readonly after: string;
  readonly marks: readonly number[];
  readonly pausesMs?: readonly number[];
};

type Line = { readonly id: string };

function anyArgs<A>(isValid: (value: unknown) => value is A) {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (value: unknown) =>
        isValid(value) ? { value } : { issues: [{ message: 'invalid' }] },
    },
  };
}

function hasId(value: unknown): value is Line {
  return typeof value === 'object' && value !== null && 'id' in value;
}

export function isMark(value: unknown): value is Mark {
  return hasId(value) && 'after' in value && 'marks' in value;
}

const MARKING: Omit<ReplicatedMutationInput<Mark>, 'name'> = {
  concerns: 'owner',
  args: anyArgs(isMark),
  sharedLater: {
    waitsMs: () => MARK_WAITS_MS,
    takesIn: {
      join: (waiting, next, elapsedMs) =>
        next.after === waiting.id
          ? {
              id: next.id,
              after: waiting.after,
              marks: [...waiting.marks, ...next.marks],
              pausesMs: [...(waiting.pausesMs ?? []), elapsedMs],
            }
          : null,
      async forget({ tx }, waiting) {
        await tx.run(
          sql`DELETE FROM tally_marks WHERE tally_marks.id = ${waiting.id}`
        );
        return { tally_marks: [waiting.id] };
      },
    },
  },
  async run({ tx, env }, { id, after, marks }) {
    const points = marks.reduce((sum, mark) => sum + mark, 0);
    await tx.run(sql`
      INSERT INTO tally_marks (id, after_id, points) VALUES (${id}, ${after}, ${points})
    `);
    if (marks.at(-1) === LAST_MARK) env.shareSoon?.();
  },
};

export const addMark = defineMutation<Mark>({ ...MARKING, name: 'addMark' });
export const addStroke = defineMutation<Mark>({
  ...MARKING,
  name: 'addStroke',
});

export const addNote = defineMutation<Line>({
  name: 'addNote',
  concerns: 'owner',
  args: anyArgs(hasId),
  sharedLater: { waitsMs: () => NOTE_WAITS_MS },
  run: async () => undefined,
});

export const sendLetter = defineMutation<Line>({
  name: 'sendLetter',
  args: anyArgs(hasId),
  run: async () => undefined,
});

export async function openTallyDb(): Promise<SqlClient> {
  const db = SqlClientImplEmulatesSqlite.open();
  await db.connect();
  await ensureFrameworkSchema(db);
  await reconcileSqliteSchema(db, registerTables([tallyMarks]));
  return db;
}
