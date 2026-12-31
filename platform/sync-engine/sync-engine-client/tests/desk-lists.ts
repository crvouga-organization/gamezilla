import { defineTable } from '@platform/db-schema-shared/define-table';
import { registerTables } from '@platform/db-schema-shared/register-tables';
import type { Topic } from '@platform/pubsub-shared/topic';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { defineMutation } from '@platform/sync-engine-shared/define-mutation';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { QueryDef } from '@platform/sync-engine-shared/queries-types';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

export const MINE = 'user:alice';
export const BOARD = 'room:board';
const EVERYBODY = 'system:desk-news';

export const TABLES = [
  'desk_notes',
  'desk_cards',
  'desk_tags',
  'desk_news',
  'desk_names',
] as const;
export type Table = (typeof TABLES)[number];

export type ListName =
  | 'notes'
  | 'pinned'
  | 'cards'
  | 'tags'
  | 'news'
  | 'names'
  | 'labels'
  | 'visitors';
type List = {
  readonly table: Table;
  readonly topic: Topic;
  readonly rows: Sql<QueryRow>;
  readonly only?: string;
};

const NOT_NOTED = sql<QueryRow>`
  SELECT n.* FROM desk_names AS n
  WHERE n.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM desk_notes AS o WHERE o.body = n.body)
  ORDER BY n.id
`;

export const LISTS: Readonly<Record<ListName, List>> = {
  notes: {
    table: 'desk_notes',
    topic: MINE,
    rows: sql`SELECT * FROM desk_notes WHERE deleted_at IS NULL ORDER BY id`,
  },
  pinned: {
    table: 'desk_notes',
    topic: MINE,
    rows: sql`
      SELECT * FROM desk_notes WHERE id = ${'mine'} AND deleted_at IS NULL
    `,
    only: 'mine',
  },
  cards: {
    table: 'desk_cards',
    topic: BOARD,
    rows: sql`SELECT * FROM desk_cards WHERE deleted_at IS NULL ORDER BY id`,
  },
  tags: {
    table: 'desk_tags',
    topic: BOARD,
    rows: sql`SELECT * FROM desk_tags WHERE deleted_at IS NULL ORDER BY id`,
  },
  news: {
    table: 'desk_news',
    topic: EVERYBODY,
    rows: sql`SELECT * FROM desk_news WHERE deleted_at IS NULL ORDER BY id`,
  },
  names: { table: 'desk_names', topic: MINE, rows: NOT_NOTED },
  labels: { table: 'desk_names', topic: MINE, rows: NOT_NOTED },
  visitors: {
    table: 'desk_names',
    topic: MINE,
    rows: sql`SELECT * FROM desk_names WHERE deleted_at IS NULL ORDER BY id`,
  },
};

export const VISITORS_TRUSTED_FOR_MS = 15 * 60_000;

export function isListName(name: string): name is ListName {
  return Object.hasOwn(LISTS, name);
}

const columns = { body: 'text' } as const;

export const schema = registerTables([
  defineTable({ domain: 'desk', name: 'desk_notes', columns }),
  defineTable({ domain: 'desk', name: 'desk_cards', columns }),
  defineTable({ domain: 'desk', name: 'desk_tags', columns }),
  defineTable({ domain: 'desk', name: 'desk_news', columns }),
  defineTable({ domain: 'desk', name: 'desk_names', columns }),
]);

type News = Pick<QueryDef, 'changesWith' | 'noticesLater' | 'trustedForMs'>;

function readAll(name: ListName, news: News = {}) {
  const { rows, table, topic } = LISTS[name];
  return defineQuery({
    hydrates: [table],
    name,
    entryChannel: () => [topic],
    ...news,
    run: async ({ db }) => ({ [table]: await db.query(rows) }),
  });
}

export const queryRegistry = {
  notes: readAll('notes', { changesWith: 'owner' }),
  pinned: readAll('pinned', { changesWith: 'owner' }),
  cards: readAll('cards', { changesWith: 'followed' }),
  tags: readAll('tags'),
  news: readAll('news', { changesWith: 'followed' }),
  names: readAll('names', {
    changesWith: 'owner',
    noticesLater: ['desk_notes'],
  }),
  labels: readAll('labels', { changesWith: 'owner' }),
  visitors: readAll('visitors', {
    changesWith: 'followed',
    trustedForMs: VISITORS_TRUSTED_FOR_MS,
  }),
};

const args = {
  '~standard': {
    version: 1 as const,
    vendor: 'example',
    validate: () => ({ value: {} }),
  },
};

export const saveNote = defineMutation({
  name: 'saveNote',
  args,
  async run({ tx, env }) {
    const at = env.now().toISOString();
    await tx.run(sql`
      INSERT INTO desk_notes (id, body, created_at, updated_at)
      VALUES (${'mine'}, ${'mine'}, ${at}, ${at})
      ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at
    `);
  },
});

function closing(name: string, close: (at: string) => Sql<unknown>) {
  return defineMutation({
    name,
    args,
    async run({ tx, env }) {
      await tx.run(close(env.now().toISOString()));
    },
  });
}

export const closeNotes = closing(
  'closeNotes',
  (at) => sql`
    UPDATE desk_notes SET body = ${'closed'}, updated_at = ${at}
    WHERE body = ${'open'} AND deleted_at IS NULL
  `
);

export const closeCards = closing(
  'closeCards',
  (at) => sql`
    UPDATE desk_cards SET body = ${'closed'}, updated_at = ${at}
    WHERE body = ${'open'} AND deleted_at IS NULL
  `
);

export const askColleague = defineMutation({
  name: 'askColleague',
  args,
  async run() {},
});

export const mutationRegistry: MutationRegistry = {
  saveNote,
  closeNotes,
  closeCards,
  askColleague,
};
