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

const DOCUMENT_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
  'owner_id',
  'game_id',
  'kind',
  'working_draft_id',
  'published_revision_id',
  'publication_count',
  'status',
] as const;

const PUBLICATION_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
  'owner_id',
  'game_id',
  'kind',
  'published_revision_id',
  'publication_count',
  'status',
  'published_at',
  'synthetic_at',
] as const;

export const DRAFT_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
  'document_id',
  'owner_id',
  'parent_id',
  'title',
  'description',
  'difficulty',
  'definition',
  'conflicted',
  'validation_status',
  'validation_issues',
  'validation_solution',
] as const;

export const REVISION_COLUMNS = [
  'id',
  'created_at',
  'updated_at',
  'deleted_at',
  'document_id',
  'owner_id',
  'game_id',
  'kind',
  'edition',
  'title',
  'description',
  'difficulty',
  'definition',
  'rules_version',
] as const;

const documentColumns = sql`
  documents.id AS documents_id,
  documents.created_at AS documents_created_at,
  documents.updated_at AS documents_updated_at,
  documents.deleted_at AS documents_deleted_at,
  documents.owner_id AS documents_owner_id,
  documents.game_id AS documents_game_id,
  documents.kind AS documents_kind,
  documents.working_draft_id AS documents_working_draft_id,
  documents.published_revision_id AS documents_published_revision_id,
  documents.publication_count AS documents_publication_count,
  documents.status AS documents_status
`;

const publicationColumns = sql`
  publications.id AS publications_id,
  publications.created_at AS publications_created_at,
  publications.updated_at AS publications_updated_at,
  publications.deleted_at AS publications_deleted_at,
  publications.owner_id AS publications_owner_id,
  publications.game_id AS publications_game_id,
  publications.kind AS publications_kind,
  publications.published_revision_id AS publications_published_revision_id,
  publications.publication_count AS publications_publication_count,
  publications.status AS publications_status,
  publications.published_at AS publications_published_at,
  publications.synthetic_at AS publications_synthetic_at
`;

export const draftColumns = sql`
  drafts.id AS drafts_id,
  drafts.created_at AS drafts_created_at,
  drafts.updated_at AS drafts_updated_at,
  drafts.deleted_at AS drafts_deleted_at,
  drafts.document_id AS drafts_document_id,
  drafts.owner_id AS drafts_owner_id,
  drafts.parent_id AS drafts_parent_id,
  drafts.title AS drafts_title,
  drafts.description AS drafts_description,
  drafts.difficulty AS drafts_difficulty,
  drafts.definition AS drafts_definition,
  drafts.conflicted AS drafts_conflicted,
  drafts.validation_status AS drafts_validation_status,
  drafts.validation_issues AS drafts_validation_issues,
  drafts.validation_solution AS drafts_validation_solution
`;

export const revisionColumns = sql`
  revisions.id AS revisions_id,
  revisions.created_at AS revisions_created_at,
  revisions.updated_at AS revisions_updated_at,
  revisions.deleted_at AS revisions_deleted_at,
  revisions.document_id AS revisions_document_id,
  revisions.owner_id AS revisions_owner_id,
  revisions.game_id AS revisions_game_id,
  revisions.kind AS revisions_kind,
  revisions.edition AS revisions_edition,
  revisions.title AS revisions_title,
  revisions.description AS revisions_description,
  revisions.difficulty AS revisions_difficulty,
  revisions.definition AS revisions_definition,
  revisions.rules_version AS revisions_rules_version
`;

const sources = [
  {
    alias: 'documents',
    table: puzzleContentDocuments.name,
    columns: DOCUMENT_COLUMNS,
  },
  {
    alias: 'publications',
    table: puzzleContentPublications.name,
    columns: PUBLICATION_COLUMNS,
  },
  {
    alias: 'drafts',
    table: puzzleContentDrafts.name,
    columns: DRAFT_COLUMNS,
  },
  {
    alias: 'revisions',
    table: puzzleContentRevisions.name,
    columns: REVISION_COLUMNS,
  },
] as const;

export const CONTENT_DOCUMENT_PROJECTION = sql`
  ${documentColumns}, ${publicationColumns}, ${draftColumns}, ${revisionColumns}
`;

export function splitDocumentContentRows(
  rows: readonly Record<string, unknown>[]
): Record<string, Record<string, unknown>[]> {
  return Object.fromEntries(
    sources.map(({ alias, table, columns }) => [
      table,
      rows.flatMap((row) =>
        typeof row[`${alias}_id`] === 'string'
          ? [
              Object.fromEntries(
                columns.map((column) => [column, row[`${alias}_${column}`]])
              ),
            ]
          : []
      ),
    ])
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
    const rows = await ctx.db.query(sql`
      WITH documents AS (
        SELECT * FROM puzzle_content_documents WHERE owner_id = ${actor} AND id IN (${requestedIds})
      ), publications AS (
        SELECT * FROM puzzle_content_publications WHERE id IN (${requestedIds})
      ), drafts AS (
        SELECT * FROM puzzle_content_drafts WHERE owner_id = ${actor} AND id IN (
          SELECT COALESCE(working_draft_id, ${String(null)}) FROM documents
        )
      ), revisions AS (
        SELECT * FROM puzzle_content_revisions WHERE id IN (
          SELECT published_revision_id FROM documents
          UNION
          SELECT published_revision_id FROM publications
        )
      ), matching_ids AS (
        SELECT id FROM documents
        UNION SELECT id FROM publications
        UNION SELECT id FROM drafts
        UNION SELECT id FROM revisions
      ), matching_content AS (
        SELECT matching_ids.id, ${CONTENT_DOCUMENT_PROJECTION}
        FROM matching_ids
        LEFT JOIN documents ON documents.id = matching_ids.id
        LEFT JOIN publications ON publications.id = matching_ids.id
        LEFT JOIN drafts ON drafts.id = matching_ids.id
        LEFT JOIN revisions ON revisions.id = matching_ids.id
      )
      SELECT * FROM matching_content ORDER BY id
    `);
    return splitDocumentContentRows(rows);
  },
});
