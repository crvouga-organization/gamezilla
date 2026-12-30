import { assert } from '@platform/assert-shared/singleton';
import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import * as z from 'zod';
import { isBundledContent } from './bundled-content';
import { compareCodeUnit } from './code-unit-compare';
import {
  CONTENT_PAGE_SIZE,
  contentCopyParams,
  contentEditionParams,
  contentIds,
} from './content-query-scope';
import {
  puzzleBuiltInContentTopic,
  puzzleContentTopic,
} from './content-topic-map';
import { contentId } from './content-types';

const PUB_PREFIX = '__pub_';
const MAX_POSTGRES_EDITION_IDS_PER_QUERY = 96;

type Row = Record<string, unknown>;

function isPostgresDb(db: unknown): boolean {
  return (
    typeof db === 'object' &&
    db !== null &&
    'dbScope' in db &&
    db.dbScope !== undefined
  );
}

function chunkIds(
  ids: readonly string[],
  maxPerQuery: number
): readonly (readonly string[])[] {
  assert.positiveInteger(
    maxPerQuery,
    'chunkIds maxPerQuery must be a positive integer'
  );
  if (ids.length <= maxPerQuery) return [ids];
  const count = Math.ceil(ids.length / maxPerQuery);
  assert.positiveInteger(
    count,
    'chunkIds chunk count must be a positive integer'
  );
  return Array.from({ length: count }, (_, index) =>
    ids.slice(index * maxPerQuery, (index + 1) * maxPerQuery)
  );
}

function splitJoinedEditionRow(row: Row): {
  readonly revision: Row;
  readonly publication: Row;
} {
  const revision: Row = {};
  const publication: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (key.startsWith(PUB_PREFIX)) {
      publication[key.slice(PUB_PREFIX.length)] = value;
    } else {
      revision[key] = value;
    }
  }
  return { revision, publication };
}

function indexJoinedEditions(rows: readonly Row[]) {
  const revisionsById = new Map<string, Row>();
  const publicationsById = new Map<string, Row>();
  for (const row of rows) {
    const { revision, publication } = splitJoinedEditionRow(row);
    revisionsById.set(String(revision['id']), revision);
    const pubId = String(publication['id']);
    if (!publicationsById.has(pubId)) publicationsById.set(pubId, publication);
  }
  return { revisionsById, publicationsById };
}

function editionResultFor(
  request: { readonly ids: readonly string[] },
  revisionsById: ReadonlyMap<string, Row>,
  publicationsById: ReadonlyMap<string, Row>
) {
  const found: Row[] = [];
  const ownerIds = new Set<string>();
  for (const id of new Set(request.ids)) {
    const revision = revisionsById.get(id);
    if (revision === undefined) continue;
    found.push(revision);
    ownerIds.add(String(revision['document_id']));
  }
  found.sort((a, b) => compareCodeUnit(String(a['id']), String(b['id'])));
  const publications: Row[] = [];
  for (const ownerId of ownerIds) {
    const publication = publicationsById.get(ownerId);
    if (publication !== undefined) publications.push(publication);
  }
  publications.sort((a, b) =>
    compareCodeUnit(String(a['id']), String(b['id']))
  );
  return {
    puzzle_content_revisions: found,
    puzzle_content_publications: publications,
  };
}

function queryJoinedEditions(
  ctx: Pick<QueryCtx, 'db'>,
  ids: readonly string[]
) {
  return ctx.db.query(sql`
    SELECT
      r.*,
      d.id AS __pub_id,
      d.created_at AS __pub_created_at,
      d.updated_at AS __pub_updated_at,
      d.deleted_at AS __pub_deleted_at,
      d.owner_id AS __pub_owner_id,
      d.game_id AS __pub_game_id,
      d.kind AS __pub_kind,
      d.published_revision_id AS __pub_published_revision_id,
      d.publication_count AS __pub_publication_count,
      d.status AS __pub_status,
      d.published_at AS __pub_published_at,
      d.synthetic_at AS __pub_synthetic_at
    FROM puzzle_content_revisions r
    INNER JOIN puzzle_content_publications d ON d.id = r.document_id
    WHERE r.id IN (${contentIds(ids)}) AND d.published_revision_id IS NOT NULL ORDER BY r.id
  `);
}

async function editionTables(
  ctx: Pick<QueryCtx, 'db'>,
  requests: readonly { readonly ids: readonly string[] }[]
) {
  const ids = [...new Set(requests.flatMap((request) => request.ids))];
  const chunks = isPostgresDb(ctx.db)
    ? chunkIds(ids, MAX_POSTGRES_EDITION_IDS_PER_QUERY)
    : [ids];
  const joined =
    chunks.length === 1
      ? await queryJoinedEditions(ctx, ids)
      : (
          await Promise.all(
            chunks.map((slice) => queryJoinedEditions(ctx, slice))
          )
        ).flat();
  const { revisionsById, publicationsById } = indexJoinedEditions(joined);
  return requests.map((request) =>
    editionResultFor(request, revisionsById, publicationsById)
  );
}

async function packItemTables(
  ctx: Pick<QueryCtx, 'db'>,
  requests: readonly { readonly revisionId: string }[]
) {
  const ids = [...new Set(requests.map((request) => request.revisionId))];
  const items = await ctx.db.query(sql`
    WITH published_packs AS (
      SELECT r.id
      FROM puzzle_content_revisions r
      INNER JOIN puzzle_content_publications d ON d.id = r.document_id
      WHERE r.id IN (${contentIds(ids)}) AND d.published_revision_id IS NOT NULL
      GROUP BY r.id
    )
    SELECT i.*
    FROM published_packs p
    INNER JOIN puzzle_content_pack_items i ON i.pack_revision_id = p.id
    ORDER BY i.position ASC NULLS LAST, i.id ASC
  `);
  const itemsByPack = new Map<string, Row[]>();
  for (const row of items) {
    const packId = String(row['pack_revision_id']);
    const bucket = itemsByPack.get(packId);
    if (bucket === undefined) itemsByPack.set(packId, [row]);
    else bucket.push(row);
  }
  return requests.map((request) => ({
    puzzle_content_pack_items: itemsByPack.get(request.revisionId) ?? [],
  }));
}

async function onlyTables<P, T>(
  read: (
    ctx: Pick<QueryCtx, 'db'>,
    requests: readonly P[]
  ) => Promise<readonly T[]>,
  ctx: Pick<QueryCtx, 'db'>,
  params: P
): Promise<T> {
  const [tables] = await read(ctx, [params]);
  assert.defined(tables, 'puzzle content read answered nothing');
  return tables;
}

export const puzzleContentEditions = defineQuery({
  hydrates: ['puzzle_content_publications', 'puzzle_content_revisions'],
  name: 'puzzleContentEditions',
  changesWith: 'followed',
  params: contentEditionParams,
  sampleParams: { ids: ['edition'] },
  limit: CONTENT_PAGE_SIZE * 2,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  entryChannel: () => [puzzleContentTopic],
  sharedCacheTopic: puzzleContentTopic,
  sharedCacheTopicFor: ({ ids }) =>
    ids.length > 0 && ids.every(isBundledContent)
      ? puzzleBuiltInContentTopic
      : puzzleContentTopic,
  runMany: editionTables,
  run: (ctx, params) => onlyTables(editionTables, ctx, params),
});

export const puzzleContentDraftCopies = defineQuery({
  hydrates: ['puzzle_content_drafts'],
  name: 'puzzleContentDraftCopies',
  changesWith: 'owner',
  heldByNewOwner: true,
  params: contentCopyParams,
  sampleParams: { documentId: 'document', afterId: '' },
  limit: CONTENT_PAGE_SIZE,
  authorize: queryRequires(PERMISSION.puzzlesReadOwnContent),
  async run(ctx, { documentId, afterId }) {
    return {
      puzzle_content_drafts: (
        await ctx.db.query(sql`
      SELECT * FROM puzzle_content_drafts WHERE document_id = ${documentId}
        AND owner_id = ${ctx.env.actorId} AND id > ${afterId} ORDER BY id
    `)
      ).slice(0, CONTENT_PAGE_SIZE),
    };
  },
});

export const puzzleContentPackItems = defineQuery({
  hydrates: ['puzzle_content_pack_items'],
  name: 'puzzleContentPackItems',
  changesWith: 'followed',
  params: z.object({ revisionId: contentId }).strict(),
  sampleParams: { revisionId: 'edition' },
  limit: 1_000,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  entryChannel: () => [puzzleContentTopic],
  sharedCacheTopic: puzzleContentTopic,
  sharedCacheTopicFor: ({ revisionId }) =>
    isBundledContent(revisionId)
      ? puzzleBuiltInContentTopic
      : puzzleContentTopic,
  runMany: packItemTables,
  run: (ctx, params) => onlyTables(packItemTables, ctx, params),
});
