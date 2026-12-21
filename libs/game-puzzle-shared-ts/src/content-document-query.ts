import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { queryRequires } from '@libs/permissions-shared-ts/query-permission';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { defineQuery } from '@pkgs/sync-engine-shared-ts/define-query';
import {
  CONTENT_PAGE_SIZE,
  contentEditionParams,
  contentIds,
} from './content-query-scope';
import {
  puzzleContentDocuments,
  puzzleContentDrafts,
  puzzleContentPublications,
  puzzleContentRevisions,
} from './content-tables';
import { puzzleContentTopic } from './content-topic-map';

type Row = Record<string, unknown>;

const documentColumns = sql`d.id AS d_id,d.created_at AS d_created_at,d.updated_at AS d_updated_at,d.deleted_at AS d_deleted_at,d.owner_id AS d_owner_id,d.game_id AS d_game_id,d.kind AS d_kind,d.working_draft_id AS d_working_draft_id,d.published_revision_id AS d_published_revision_id,d.publication_count AS d_publication_count,d.status AS d_status`;

const publicationColumns = sql`p.id AS p_id,p.created_at AS p_created_at,p.updated_at AS p_updated_at,p.deleted_at AS p_deleted_at,p.owner_id AS p_owner_id,p.game_id AS p_game_id,p.kind AS p_kind,p.published_revision_id AS p_published_revision_id,p.publication_count AS p_publication_count,p.status AS p_status,p.published_at AS p_published_at,p.synthetic_at AS p_synthetic_at`;

export const draftColumns = sql`f.id AS f_id,f.created_at AS f_created_at,f.updated_at AS f_updated_at,f.deleted_at AS f_deleted_at,f.document_id AS f_document_id,f.owner_id AS f_owner_id,f.parent_id AS f_parent_id,f.title AS f_title,f.description AS f_description,f.difficulty AS f_difficulty,f.definition AS f_definition,f.conflicted AS f_conflicted,f.validation_status AS f_validation_status,f.validation_issues AS f_validation_issues,f.validation_solution AS f_validation_solution`;

export const revisionColumns = sql`r.id AS r_id,r.created_at AS r_created_at,r.updated_at AS r_updated_at,r.deleted_at AS r_deleted_at,r.document_id AS r_document_id,r.owner_id AS r_owner_id,r.game_id AS r_game_id,r.kind AS r_kind,r.edition AS r_edition,r.title AS r_title,r.description AS r_description,r.difficulty AS r_difficulty,r.definition AS r_definition,r.rules_version AS r_rules_version`;

export const CONTENT_DOCUMENT_PROJECTION = sql`${documentColumns},${publicationColumns},${draftColumns},${revisionColumns}`;

export function extractPrefixedRows(
  rows: readonly Row[],
  prefix: string
): Row[] {
  const idKey = `${prefix}id`;
  const len = prefix.length;
  const out: Row[] = [];
  for (const row of rows) {
    if (typeof row[idKey] !== 'string') continue;
    const item: Row = {};
    for (const [key, value] of Object.entries(row)) {
      if (key.startsWith(prefix)) item[key.slice(len)] = value;
    }
    out.push(item);
  }
  return out;
}

const sources = [
  ['d_', puzzleContentDocuments.name],
  ['p_', puzzleContentPublications.name],
  ['f_', puzzleContentDrafts.name],
  ['r_', puzzleContentRevisions.name],
] as const;

export function splitDocumentContentRows(
  rows: readonly Row[]
): Record<string, Row[]> {
  return Object.fromEntries(
    sources.map(([prefix, table]) => [table, extractPrefixedRows(rows, prefix)])
  );
}

export const puzzleContentDocumentsById = defineQuery({
  name: 'puzzleContentDocumentsById',
  params: contentEditionParams,
  sampleParams: { ids: ['document'] },
  limit: CONTENT_PAGE_SIZE * 4,
  authorize: queryRequires(PERMISSION.puzzlesReadOwnContent),
  entryChannel: (_params, ctx) => [`user:${ctx.actorId}`, puzzleContentTopic],
  async run(ctx, { ids }) {
    const actor = ctx.env.actorId;
    const requestedIds = contentIds(ids);
    const rows = await ctx.db.query(
      sql`WITH d AS (SELECT * FROM puzzle_content_documents WHERE owner_id=${actor} AND id IN (${requestedIds})),p AS (SELECT * FROM puzzle_content_publications WHERE id IN (${requestedIds})),f AS (SELECT * FROM puzzle_content_drafts WHERE owner_id=${actor} AND id IN (SELECT COALESCE(working_draft_id,${String(null)}) FROM d)),r AS (SELECT * FROM puzzle_content_revisions WHERE id IN (SELECT published_revision_id FROM d UNION SELECT published_revision_id FROM p)),m AS (SELECT id FROM d UNION SELECT id FROM p UNION SELECT id FROM f UNION SELECT id FROM r),mc AS (SELECT m.id,${CONTENT_DOCUMENT_PROJECTION} FROM m LEFT JOIN d ON d.id=m.id LEFT JOIN p ON p.id=m.id LEFT JOIN f ON f.id=m.id LEFT JOIN r ON r.id=m.id) SELECT * FROM mc ORDER BY id`
    );
    return splitDocumentContentRows(rows);
  },
});
