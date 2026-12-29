import { assert } from '@platform/assert-shared/singleton';
import type { Clock } from '@platform/clock-shared/types';
import type { Logger } from '@platform/logger-shared/logger';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { bulk, join } from '@platform/sql-shared/sql';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import {
  numberedTransaction,
  type RaisedNumbers,
} from '@platform/sync-engine-server/numbered-transaction';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import {
  BUNDLED_PUBLISHED_EPOCH_MS,
  builtInEditions,
} from '@product/game-puzzle-shared/bundled-content';
import { BUILT_IN_PACK_LIMIT } from '@product/game-puzzle-shared/content-queries';
import {
  puzzleBuiltInContentTopic,
  puzzleContentTopic,
} from '@product/game-puzzle-shared/content-topic-map';
import type {
  ContentDocument,
  ContentRevision,
} from '@product/game-puzzle-shared/content-types';
import {
  type BuiltInPackItem,
  builtInPackItems,
} from '@product/puzzle-import-shared/built-in-pack-items';

export type BuiltInPackSet = {
  readonly gameId: string;
  readonly rulesVersion: number;
  readonly packs: readonly BundledPuzzlePack[];
};

export type BuiltInPackPorts = {
  readonly clock: Clock;
  readonly logger: Logger;

  readonly pubsub: PubSub | null;
};

export type BuiltInPackSummary = {
  readonly gameId: string;
  readonly packs: number;
  readonly puzzles: number;

  readonly replaced: number;
};

const PUBLISHED_EPOCH_MS = BUNDLED_PUBLISHED_EPOCH_MS;
const ROWS_PER_STATEMENT = 400;
const BUILT_IN_TOPICS = [puzzleContentTopic, puzzleBuiltInContentTopic];
const BUILT_IN_TABLES = [
  'puzzle_content_documents',
  'puzzle_content_revisions',
  'puzzle_content_publications',
  'puzzle_content_pack_items',
] as const;

type Stored = {
  readonly id: string;
  readonly game_id: string;
  readonly kind: string;
  readonly status: string;
  readonly published_revision_id: string;
  readonly publication_count: number;
  readonly published_at: string | Date | null;
};

type Plan = {
  readonly documents: readonly (readonly [ContentDocument, number])[];
  readonly reordered: readonly (readonly [ContentDocument, number])[];
  readonly retiredPackIds: readonly string[];
  readonly revisions: readonly ContentRevision[];
  readonly items: readonly BuiltInPackItem[];
  readonly packs: number;
  readonly puzzles: number;
  readonly replaced: number;
};

type PlanBuilder = {
  documents: (readonly [ContentDocument, number])[];
  reordered: (readonly [ContentDocument, number])[];
  retiredPackIds: string[];
  revisions: ContentRevision[];
  items: BuiltInPackItem[];
  packs: number;
  puzzles: number;
  replaced: number;
};

function chunks<T>(rows: readonly T[]): readonly (readonly T[])[] {
  const chunkCount = Math.ceil(rows.length / ROWS_PER_STATEMENT);
  assert.nonNegativeInteger(
    chunkCount,
    'built-in pack seed chunk count must be a non-negative integer'
  );
  return Array.from({ length: chunkCount }, (_, index) =>
    rows.slice(index * ROWS_PER_STATEMENT, (index + 1) * ROWS_PER_STATEMENT)
  );
}

async function insertChunked<T>(
  rows: readonly T[],
  insert: (chunk: readonly T[]) => Promise<unknown>
): Promise<void> {
  for (const chunk of chunks(rows)) await insert(chunk);
}

function packOrder(set: BuiltInPackSet): Map<string, number> {
  return new Map(
    set.packs.map((pack, index) => [`bundled:${set.gameId}:${pack.id}`, index])
  );
}

type Candidate = {
  readonly document: ContentDocument;
  readonly revision: ContentRevision;
  readonly prior: Stored | undefined;
  readonly ordinal: number;
};

function addEdition(plan: PlanBuilder, candidate: Candidate): void {
  const { document, revision, prior, ordinal } = candidate;
  if (
    prior?.status === 'published' &&
    prior.published_revision_id === revision.id
  ) {
    if (
      document.kind === 'pack' &&
      (prior.published_at === null ||
        new Date(prior.published_at).getTime() !== PUBLISHED_EPOCH_MS + ordinal)
    )
      plan.reordered.push([
        { ...document, publication_count: prior.publication_count },
        ordinal,
      ]);
    return;
  }
  const count = (prior?.publication_count ?? 0) + 1;
  if (prior !== undefined) plan.replaced += 1;
  plan.documents.push([{ ...document, publication_count: count }, ordinal]);
  plan.revisions.push({ ...revision, edition: count });
  if (document.kind === 'pack') {
    plan.packs += 1;
    plan.items.push(...builtInPackItems(revision));
  } else plan.puzzles += 1;
}

function planEditions(
  editions: ReturnType<typeof builtInEditions>,
  stored: ReadonlyMap<string, Stored>,
  order: ReadonlyMap<string, number>
): Plan {
  const revisions = new Map(editions.revisions.map((rev) => [rev.id, rev]));
  const plan: PlanBuilder = {
    documents: [],
    reordered: [],
    retiredPackIds: [],
    revisions: [],
    items: [],
    packs: 0,
    puzzles: 0,
    replaced: 0,
  };
  let ordinal = 0;
  for (const document of editions.documents) {
    const revision = revisions.get(document.published_revision_id ?? '');
    if (revision === undefined) continue;
    if (document.kind === 'pack') ordinal = order.get(document.id) ?? ordinal;
    addEdition(plan, {
      document,
      revision,
      prior: stored.get(document.id),
      ordinal,
    });
  }
  for (const [id, row] of stored) {
    if (row.kind === 'pack' && !order.has(id) && row.status !== 'withdrawn') {
      plan.retiredPackIds.push(id);
    }
  }
  return plan;
}

export class SeedBuiltInPacks {
  constructor(
    private readonly db: SqlClient,
    private readonly ports: BuiltInPackPorts
  ) {}

  async run(
    sets: readonly BuiltInPackSet[]
  ): Promise<readonly BuiltInPackSummary[]> {
    const summaries: BuiltInPackSummary[] = [];
    const at = new Date(this.ports.clock.now()).toISOString();
    for (let k = 0; k < 19; k++) {
      const rows = Array.from({ length: 100 }, (_, i) => {
        const n = k * 100 + i;
        const when = new Date(Date.parse('2026-12-20T00:00:00.000Z') + n * 60_000).toISOString();
        return sql`(${`stale-${n}`}, ${`owner-${n % 400}`}, ${'sokoban'}, ${'pack'}, ${`stale-rev-${n}`}, ${1}, ${'withdrawn'}, ${when}, ${when}, ${when}, ${when})`;
      });
      await this.db.run(sql`INSERT INTO puzzle_content_publications (id, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, synthetic_at, created_at, updated_at) VALUES ${join(rows)} ON CONFLICT (id) DO NOTHING`);
    }
    console.log('SEEDED STALE');
    let numbers: RaisedNumbers | undefined;
    for (const set of sets) {
      if (set.packs.length > BUILT_IN_PACK_LIMIT)
        throw new Error(
          `${set.gameId}: ${set.packs.length} packs exceed the ${BUILT_IN_PACK_LIMIT} a library lists`
        );
    }
    const storedByGame = await this.#storedAll(sets.map((set) => set.gameId));
    for (const set of sets) {
      const plan = this.#plan(set, storedByGame.get(set.gameId) ?? new Map());
      if (
        plan.documents.length > 0 ||
        plan.reordered.length > 0 ||
        plan.retiredPackIds.length > 0
      ) {
        ({ numbers } = await numberedTransaction(
          this.db,
          (tx) => this.#write(tx, plan, at),
          {
            now: this.ports.clock.now,
            changed: () => changesTo(BUILT_IN_TOPICS, BUILT_IN_TABLES),
          }
        ));
      }
      this.ports.logger.info('seed:puzzle-packs: game done', {
        gameId: set.gameId,
        packs: plan.packs,
        puzzles: plan.puzzles,
        replaced: plan.replaced,
      });
      summaries.push({
        gameId: set.gameId,
        packs: plan.packs,
        puzzles: plan.puzzles,
        replaced: plan.replaced,
      });
    }
    if (numbers !== undefined)
      await notifyChannels({
        sql: this.db,
        pubsub: this.ports.pubsub,
        topics: BUILT_IN_TOPICS,
        numbers,
        tables: BUILT_IN_TABLES,
        now: this.ports.clock.now,
        label: 'seed-platform-packs',
      });
    return summaries;
  }

  async #storedAll(
    gameIds: readonly string[]
  ): Promise<Map<string, Map<string, Stored>>> {
    const byGame = new Map<string, Map<string, Stored>>();
    const unique = [...new Set(gameIds)];
    if (unique.length === 0) return byGame;
    const rows = await this.db.query(sql<Stored>`
          SELECT docs.id, docs.game_id, docs.kind, docs.status, docs.published_revision_id, docs.publication_count, pubs.published_at
          FROM puzzle_content_documents AS docs
          LEFT JOIN puzzle_content_publications AS pubs ON pubs.id = docs.id
          WHERE docs.deleted_at IS NULL
            AND docs.owner_id = 'bundled'
            AND docs.game_id IN (${join(unique.map((id) => sql`${id}`))})
        `);
    for (const row of rows) {
      let map = byGame.get(row.game_id);
      if (map === undefined) {
        map = new Map<string, Stored>();
        byGame.set(row.game_id, map);
      }
      map.set(row.id, row);
    }
    return byGame;
  }

  #plan(set: BuiltInPackSet, stored: ReadonlyMap<string, Stored>): Plan {
    const editions = builtInEditions(
      set.gameId,
      { rulesVersion: set.rulesVersion },
      set.packs
    );
    return planEditions(editions, stored, packOrder(set));
  }

  async #write(tx: SqlClient, plan: Plan, at: string): Promise<void> {
    if (plan.revisions.length > 0)
      await insertChunked(plan.revisions, (rows) =>
        tx.run(revisionInsert(rows, at))
      );
    if (plan.documents.length > 0)
      await insertChunked(plan.documents, (rows) =>
        tx.run(documentInsert(rows, at))
      );
    const publications = [...plan.documents, ...plan.reordered];
    if (publications.length > 0)
      await insertChunked(publications, (rows) =>
        tx.run(publicationInsert(rows, at))
      );
    if (plan.items.length > 0)
      await insertChunked(plan.items, (rows) =>
        tx.run(packItemInsert(rows, at))
      );
    if (plan.retiredPackIds.length > 0) {
      await insertChunked(plan.retiredPackIds, async (ids) => {
        await tx.run(retireDocuments(ids, at));
        await tx.run(retirePublications(ids, at));
      });
    }
  }
}

function retireDocuments(ids: readonly string[], at: string) {
  return sql`UPDATE puzzle_content_documents
        SET status = ${'withdrawn'}, updated_at = ${at}
        WHERE owner_id = 'bundled' AND deleted_at IS NULL AND id IN (${join(
          ids.map((id) => sql`${id}`)
        )})`;
}

function retirePublications(ids: readonly string[], at: string) {
  return sql`UPDATE puzzle_content_publications
        SET status = ${'withdrawn'}, updated_at = ${at}
        WHERE owner_id = 'bundled' AND deleted_at IS NULL AND id IN (${join(
          ids.map((id) => sql`${id}`)
        )})`;
}

function revisionInsert(rows: readonly ContentRevision[], at: string) {
  return sql`INSERT INTO puzzle_content_revisions
        (id, document_id, owner_id, game_id, kind, edition, title, description, difficulty, definition, rules_version, created_at, updated_at, deleted_at)
        VALUES ${bulk(
          rows.map((r) => [
            r.id,
            r.document_id,
            r.owner_id,
            r.game_id,
            r.kind,
            r.edition,
            r.title,
            r.description,
            r.difficulty,
            r.definition,
            r.rules_version,
            at,
            at,
            null,
          ])
        )}
        ON CONFLICT (id) DO NOTHING`;
}

function documentInsert(
  rows: readonly (readonly [ContentDocument, number])[],
  at: string
) {
  return sql`INSERT INTO puzzle_content_documents
        (id, owner_id, game_id, kind, working_draft_id, published_revision_id, publication_count, status, created_at, updated_at, deleted_at)
        VALUES ${bulk(
          rows.map(([d]) => [
            d.id,
            d.owner_id,
            d.game_id,
            d.kind,
            null,
            d.published_revision_id,
            d.publication_count,
            'published',
            at,
            at,
            null,
          ])
        )}
        ON CONFLICT (id) DO UPDATE SET
          published_revision_id = excluded.published_revision_id,
          publication_count = excluded.publication_count,
          status = excluded.status,
          updated_at = excluded.updated_at`;
}

function publicationInsert(
  rows: readonly (readonly [ContentDocument, number])[],
  at: string
) {
  return sql`INSERT INTO puzzle_content_publications
        (id, owner_id, game_id, kind, published_revision_id, publication_count, status, published_at, created_at, updated_at, deleted_at)
        VALUES ${bulk(
          rows.map(([d, ordinal]) => [
            d.id,
            d.owner_id,
            d.game_id,
            d.kind,
            d.published_revision_id,
            d.publication_count,
            'published',
            new Date(PUBLISHED_EPOCH_MS + ordinal).toISOString(),
            at,
            at,
            null,
          ])
        )}
        ON CONFLICT (id) DO UPDATE SET
          published_revision_id = excluded.published_revision_id,
          publication_count = excluded.publication_count,
          status = excluded.status,
          published_at = excluded.published_at,
          updated_at = excluded.updated_at`;
}

function packItemInsert(rows: readonly BuiltInPackItem[], at: string) {
  return sql`INSERT INTO puzzle_content_pack_items
        (id, owner_id, pack_revision_id, puzzle_id, puzzle_revision_id, position, created_at, updated_at, deleted_at)
        VALUES ${bulk(
          rows.map((item) => [
            item.id,
            item.owner_id,
            item.pack_revision_id,
            item.puzzle_id,
            item.puzzle_revision_id,
            item.position,
            at,
            at,
            null,
          ])
        )}
        ON CONFLICT (id) DO NOTHING`;
}
