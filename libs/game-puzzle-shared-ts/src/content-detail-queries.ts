import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import * as z from 'zod';
import {
  CONTENT_PAGE_SIZE,
  contentCopyParams,
  contentEditionParams,
  contentIds,
} from './content-query-scope';
import { puzzleContentTopic } from './content-topic-map';
import { contentId } from './content-types';

async function editionTables(
  ctx: QueryCtx,
  requests: readonly { readonly ids: readonly string[] }[]
) {
  const ids = [...new Set(requests.flatMap((request) => request.ids))];
  const revisions = await ctx.db.query(sql`
    SELECT r.* FROM puzzle_content_revisions r
    INNER JOIN puzzle_content_publications d ON d.id = r.document_id
    WHERE r.id IN (${contentIds(ids)}) AND d.published_revision_id IS NOT NULL ORDER BY r.id
  `);
  const documents = [
    ...new Set(revisions.map((row) => String(row['document_id']))),
  ];
  const publications =
    documents.length === 0
      ? []
      : await ctx.db.query(
          sql`SELECT * FROM puzzle_content_publications WHERE id IN (${contentIds(documents)}) ORDER BY id`
        );
  return requests.map((request) => {
    const wanted = new Set(request.ids);
    const found = revisions.filter((row) => wanted.has(String(row['id'])));
    const owners = new Set(found.map((row) => String(row['document_id'])));
    return {
      puzzle_content_revisions: found,
      puzzle_content_publications: publications.filter((row) =>
        owners.has(String(row['id']))
      ),
    };
  });
}

async function packItemTables(
  ctx: QueryCtx,
  requests: readonly { readonly revisionId: string }[]
) {
  const ids = [...new Set(requests.map((request) => request.revisionId))];
  const items = await ctx.db.query(sql`
    SELECT i.* FROM puzzle_content_pack_items i
    INNER JOIN puzzle_content_revisions r ON r.id = i.pack_revision_id
    INNER JOIN puzzle_content_publications d ON d.id = r.document_id
    WHERE r.id IN (${contentIds(ids)}) AND d.published_revision_id IS NOT NULL ORDER BY i.position ASC NULLS LAST, i.id ASC
  `);
  return requests.map((request) => ({
    puzzle_content_pack_items: items.filter(
      (row) => row['pack_revision_id'] === request.revisionId
    ),
  }));
}

async function onlyTables<P, T>(
  read: (ctx: QueryCtx, requests: readonly P[]) => Promise<readonly T[]>,
  ctx: QueryCtx,
  params: P
): Promise<T> {
  const [tables] = await read(ctx, [params]);
  assert.defined(tables, 'puzzle content read answered nothing');
  return tables;
}

export const puzzleContentEditions = defineQuery({
  name: 'puzzleContentEditions',
  params: contentEditionParams,
  sampleParams: { ids: ['edition'] },
  limit: CONTENT_PAGE_SIZE * 2,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  entryChannel: () => [puzzleContentTopic],
  sharedCacheTopic: puzzleContentTopic,
  runMany: editionTables,
  run: (ctx, params) => onlyTables(editionTables, ctx, params),
});

export const puzzleContentDraftCopies = defineQuery({
  name: 'puzzleContentDraftCopies',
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
  name: 'puzzleContentPackItems',
  params: z.object({ revisionId: contentId }).strict(),
  sampleParams: { revisionId: 'edition' },
  limit: 1_000,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  entryChannel: () => [puzzleContentTopic],
  sharedCacheTopic: puzzleContentTopic,
  runMany: packItemTables,
  run: (ctx, params) => onlyTables(packItemTables, ctx, params),
});
