import { CONTENT_QUERIES } from '@libs/game-puzzle-shared-ts/content-query-registry';
import { SqlClientImplBunSqlite } from '@pkgs/sql-client-sqlite-root-server-ts/impl-bun-sqlite';
import sql, { bulk } from '@pkgs/sql-root-shared-ts/sql';
import { runSqlChunks } from '@pkgs/sql-root-shared-ts/sql-batches';
import {
  type QueryTruncation,
  runQuery,
} from '@pkgs/sync-engine-server-ts/run-query';
import { queryRegistry } from '@pkgs/sync-engine-shared-ts/queries-registry';
import type { ContentFixture } from './content-fixture';
import { withContentFixture } from './content-fixture';

export const withContentQueryFixture = (
  run: (fixture: ContentFixture) => Promise<void>
) => withContentFixture(run, SqlClientImplBunSqlite.openMemory());

const stamp = '2026-10-23T00:00:00.000Z';
export const ROWS_PER_INSERT = 64;
export const contentQueryId = (index: number): string =>
  `p${String(index).padStart(4, '0')}`;
export const contentQueryPublishedAt = (index: number): string =>
  new Date(Date.parse(stamp) + Math.floor(index / 2) * 60_000).toISOString();

export type PublishedSeed = {
  readonly id: string;
  readonly ownerId: string;
  readonly kind: 'puzzle' | 'pack';
  readonly publishedAt: string;
};

export async function insertPublications(
  fixture: ContentFixture,
  seeds: readonly PublishedSeed[]
): Promise<void> {
  await runSqlChunks(seeds, ROWS_PER_INSERT, async (chunk) => {
    await fixture.db.run(sql`
      INSERT INTO puzzle_content_publications (id, owner_id, game_id, kind,
        published_revision_id, publication_count, status, published_at,
        created_at, updated_at, deleted_at)
      VALUES ${bulk(
        chunk.map((seed) => [
          seed.id,
          seed.ownerId,
          'pile',
          seed.kind,
          `${seed.id}-edition`,
          1,
          'published',
          seed.publishedAt,
          stamp,
          stamp,
          null,
        ])
      )}`);
  });
}

export type RevisionSeed = {
  readonly documentId: string;
  readonly ownerId: string;
  readonly kind: 'puzzle' | 'pack';
  readonly definition: string;
};

export async function insertRevisions(
  fixture: ContentFixture,
  seeds: readonly RevisionSeed[]
): Promise<void> {
  await runSqlChunks(seeds, ROWS_PER_INSERT, async (chunk) => {
    await fixture.db.run(sql`
      INSERT INTO puzzle_content_revisions (id, document_id, owner_id, game_id,
        kind, edition, title, description, difficulty, definition,
        rules_version, created_at, updated_at, deleted_at)
      VALUES ${bulk(
        chunk.map((seed) => [
          `${seed.documentId}-edition`,
          seed.documentId,
          seed.ownerId,
          'pile',
          seed.kind,
          1,
          seed.documentId,
          '',
          '',
          seed.definition,
          1,
          stamp,
          stamp,
          null,
        ])
      )}`);
  });
}

async function insertDocuments(
  fixture: ContentFixture,
  ids: readonly string[]
): Promise<void> {
  await runSqlChunks(ids, ROWS_PER_INSERT, async (chunk) => {
    await fixture.db.run(sql`
      INSERT INTO puzzle_content_documents (id, owner_id, game_id, kind,
        working_draft_id, published_revision_id, publication_count, status,
        created_at, updated_at, deleted_at)
      VALUES ${bulk(
        chunk.map((id) => [
          id,
          'alice',
          'pile',
          'puzzle',
          `${id}-edition`,
          `${id}-edition`,
          1,
          'published',
          stamp,
          stamp,
          null,
        ])
      )}`);
  });
}

async function insertDrafts(
  fixture: ContentFixture,
  drafts: readonly { readonly id: string; readonly documentId: string }[]
): Promise<void> {
  await runSqlChunks(drafts, ROWS_PER_INSERT, async (chunk) => {
    await fixture.db.run(sql`
      INSERT INTO puzzle_content_drafts (id, document_id, owner_id, parent_id,
        title, description, difficulty, definition, conflicted,
        validation_status, validation_issues, validation_solution,
        created_at, updated_at, deleted_at)
      VALUES ${bulk(
        chunk.map((draft) => [
          draft.id,
          draft.documentId,
          'alice',
          null,
          draft.documentId,
          '',
          '',
          'pile:3:white',
          false,
          'valid',
          '[]',
          null,
          stamp,
          stamp,
          null,
        ])
      )}`);
  });
}

export async function seedLargeContentCatalogue(
  fixture: ContentFixture
): Promise<void> {
  const ids = Array.from({ length: 1_025 }, (_, index) =>
    contentQueryId(index)
  );
  await insertDocuments(fixture, ids);
  await insertPublications(
    fixture,
    ids.map((id, index) => ({
      id,
      ownerId: 'alice',
      kind: 'puzzle',
      publishedAt: contentQueryPublishedAt(index),
    }))
  );
  await insertRevisions(
    fixture,
    ids.map((id) => ({
      documentId: id,
      ownerId: 'alice',
      kind: 'puzzle',
      definition: 'pile:3:white',
    }))
  );
  const drafts = ids.map((id) => ({ id: `${id}-edition`, documentId: id }));
  for (let index = 0; index < 1_025; index++)
    drafts.push({
      id: `copy-${String(index).padStart(4, '0')}`,
      documentId: 'p0000',
    });
  await insertDrafts(fixture, drafts);
}

export function contentQueryRunner(fixture: ContentFixture) {
  const truncations: QueryTruncation[] = [];
  const reads: number[] = [];
  const query = fixture.db.query.bind(fixture.db);
  fixture.db.query = async (statement) => {
    const rows = await query(statement);
    reads.push(rows.length);
    return rows;
  };
  let checkpoint = 0;
  const run = (name: string, params: unknown) =>
    runQuery(
      {
        db: fixture.db,
        registry: queryRegistry(CONTENT_QUERIES),
        auth: fixture.env,
        nextCheckpoint: () => String(++checkpoint),
        strictQueryLimits: true,
        onTruncated: (event) => truncations.push(event),
      },
      { name, params }
    );
  return { run, truncations, reads };
}
