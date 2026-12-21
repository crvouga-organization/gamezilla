import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import * as z from 'zod';
import { BUNDLED_OWNER_ID } from './bundled-content';
import { compareCodeUnit } from './code-unit-compare';
import {
  CONTENT_PAGE_SIZE,
  contentPageCondition,
  contentPageParams,
  contentPublishedCondition,
  contentPublishedParams,
  PUBLISHED_PAGE_START,
} from './content-query-scope';
import {
  puzzleContentTopic,
  puzzlePlatformContentTopic,
} from './content-topic-map';
import { contentId } from './content-types';

type Row = Record<string, unknown>;

const REV_PREFIX = '__rev_';

const REVISION_PROJECTION = sql`
  r.id AS __rev_id,
  r.created_at AS __rev_created_at,
  r.updated_at AS __rev_updated_at,
  r.deleted_at AS __rev_deleted_at,
  r.owner_id AS __rev_owner_id,
  r.document_id AS __rev_document_id,
  r.game_id AS __rev_game_id,
  r.kind AS __rev_kind,
  r.edition AS __rev_edition,
  r.title AS __rev_title,
  r.description AS __rev_description,
  r.difficulty AS __rev_difficulty,
  r.definition AS __rev_definition,
  r.rules_version AS __rev_rules_version
`;

function splitPublicationAndRevisionRows(
  rows: readonly Row[],
  pageSize: number
): {
  readonly puzzle_content_publications: Row[];
  readonly puzzle_content_revisions: Row[];
} {
  const publications: Row[] = [];
  const revisionsById = new Map<string, Row>();
  for (const row of rows.slice(0, pageSize)) {
    const publication: Row = {};
    const revision: Row = {};
    for (const [key, value] of Object.entries(row)) {
      if (key.startsWith(REV_PREFIX)) {
        revision[key.slice(REV_PREFIX.length)] = value;
      } else {
        publication[key] = value;
      }
    }
    publications.push(publication);
    const revId = revision['id'];
    if (typeof revId === 'string' && !revisionsById.has(revId)) {
      revisionsById.set(revId, revision);
    }
  }
  const revisions = [...revisionsById.values()].sort((a, b) =>
    compareCodeUnit(String(a['id']), String(b['id']))
  );
  return {
    puzzle_content_publications: publications,
    puzzle_content_revisions: revisions,
  };
}

export const puzzleContentOwned = defineQuery({
  name: 'puzzleContentOwned',
  params: contentPageParams,
  sampleParams: { gameId: 'game', afterId: '' },
  limit: CONTENT_PAGE_SIZE * 4,
  authorize: queryRequires(PERMISSION.puzzlesReadOwnContent),
  async run(ctx, params) {
    const actor = ctx.env.actorId;
    const pageCondition = contentPageCondition(params);
    const [documents, publications, drafts, revisions] = await Promise.all([
      ctx.db.query(sql`
        SELECT * FROM puzzle_content_documents
        WHERE owner_id = ${actor} AND game_id = ${params.gameId}
          AND ${pageCondition}
        ORDER BY id
      `),
      ctx.db.query(sql`
        WITH docs AS (
          SELECT id FROM puzzle_content_documents
          WHERE owner_id = ${actor} AND game_id = ${params.gameId}
            AND ${pageCondition}
          ORDER BY id
          LIMIT 32
        )
        SELECT * FROM puzzle_content_publications
        WHERE owner_id = ${actor}
          AND id IN (SELECT id FROM docs)
        ORDER BY id
      `),
      ctx.db.query(sql`
        WITH docs AS (
          SELECT working_draft_id FROM puzzle_content_documents
          WHERE owner_id = ${actor} AND game_id = ${params.gameId}
            AND ${pageCondition}
          ORDER BY id
          LIMIT 32
        )
        SELECT * FROM puzzle_content_drafts
        WHERE owner_id = ${actor}
          AND id IN (SELECT working_draft_id FROM docs WHERE working_draft_id IS NOT NULL)
        ORDER BY id
      `),
      ctx.db.query(sql`
        WITH docs AS (
          SELECT published_revision_id FROM puzzle_content_documents
          WHERE owner_id = ${actor} AND game_id = ${params.gameId}
            AND ${pageCondition}
          ORDER BY id
          LIMIT 32
        )
        SELECT * FROM puzzle_content_revisions
        WHERE owner_id = ${actor}
          AND id IN (SELECT published_revision_id FROM docs WHERE published_revision_id IS NOT NULL)
        ORDER BY id
      `),
    ]);
    return {
      puzzle_content_documents: documents.slice(0, CONTENT_PAGE_SIZE),
      puzzle_content_publications: publications,
      puzzle_content_drafts: drafts,
      puzzle_content_revisions: revisions,
    };
  },
});

export const puzzleContentPublished = defineQuery({
  name: 'puzzleContentPublished',
  params: contentPublishedParams,
  sampleParams: { gameId: 'game', ...PUBLISHED_PAGE_START },
  limit: CONTENT_PAGE_SIZE * 2,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  entryChannel: () => [puzzleContentTopic],
  sharedCacheTopic: puzzleContentTopic,
  async run(ctx, params) {
    const joined = await ctx.db.query(sql`
      WITH pubs AS (
        SELECT * FROM puzzle_content_publications
        WHERE game_id = ${params.gameId} AND published_revision_id IS NOT NULL
          AND owner_id <> ${BUNDLED_OWNER_ID}
          AND ${contentPublishedCondition(params)}
        ORDER BY published_at DESC, id DESC
        LIMIT 32
      )
      SELECT d.*, ${REVISION_PROJECTION}
      FROM pubs AS d
      LEFT JOIN puzzle_content_revisions AS r ON r.id = d.published_revision_id
      ORDER BY d.published_at DESC, d.id DESC
    `);
    return splitPublicationAndRevisionRows(joined, CONTENT_PAGE_SIZE);
  },
});

export const PLATFORM_PACK_LIMIT = CONTENT_PAGE_SIZE * 2;

export const puzzleContentPlatformPacks = defineQuery({
  name: 'puzzleContentPlatformPacks',
  params: z.object({ gameId: contentId }).strict(),
  sampleParams: { gameId: 'game' },
  limit: PLATFORM_PACK_LIMIT * 2,
  authorize: queryRequires(PERMISSION.puzzlesPlay),
  entryChannel: () => [puzzlePlatformContentTopic],
  sharedCacheTopic: puzzlePlatformContentTopic,
  async run(ctx, params) {
    const joined = await ctx.db.query(sql`
      WITH pubs AS (
        SELECT * FROM puzzle_content_publications
        WHERE game_id = ${params.gameId} AND kind = 'pack'
          AND owner_id = ${BUNDLED_OWNER_ID} AND published_revision_id IS NOT NULL
        ORDER BY published_at ASC NULLS FIRST, id ASC
        LIMIT 64
      )
      SELECT d.*, ${REVISION_PROJECTION}
      FROM pubs AS d
      LEFT JOIN puzzle_content_revisions AS r ON r.id = d.published_revision_id
      ORDER BY d.published_at ASC NULLS FIRST, d.id ASC
    `);
    return splitPublicationAndRevisionRows(joined, PLATFORM_PACK_LIMIT);
  },
});
