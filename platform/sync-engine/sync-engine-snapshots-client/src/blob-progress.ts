import sql from '@platform/sql-shared/sql';
import type { OperationUpload } from '@platform/sync-engine-results-shared/operation-outcome';
import {
  SYNC_ENGINE_STAGED_BLOB_CHUNKS,
  SYNC_ENGINE_STAGED_BLOBS,
  SYNC_ENGINE_STAGED_MUTATION_BLOBS,
} from '@platform/sync-engine-shared/tables';

export const UPLOAD_INTERRUPTED = 'upload_interrupted';

export const BLOB_PROGRESS_TABLES = [
  SYNC_ENGINE_STAGED_BLOBS,
  SYNC_ENGINE_STAGED_BLOB_CHUNKS,
] as const;

export const STAGED_BLOB_TABLES = [
  ...BLOB_PROGRESS_TABLES,
  SYNC_ENGINE_STAGED_MUTATION_BLOBS,
] as const;

export type UploadRow = {
  readonly blobs: number | string;
  readonly total: number | string;
  readonly sent: number | string;
  readonly interrupted: number | string;
};

export function mutationUploadQuery(mutationId: string) {
  return sql<UploadRow>`
    SELECT COUNT(*) AS blobs, COALESCE(SUM(b.size), 0) AS total,
      COALESCE(SUM(b.uploaded_bytes), 0) AS sent,
      COALESCE(MAX(CASE WHEN b.error_code = ${UPLOAD_INTERRUPTED} THEN 1 ELSE 0 END), 0) AS interrupted
    FROM sync_engine_staged_mutation_blobs l
    JOIN sync_engine_staged_blobs b ON b.blob_id = l.blob_id
    WHERE l.mutation_id = ${mutationId}
  `;
}

export function uploadFromRow(
  row: UploadRow | undefined
): OperationUpload | undefined {
  if (row === undefined || Number(row.blobs) === 0) return undefined;
  const totalBytes = Number(row.total);
  return {
    sentBytes: Math.min(Number(row.sent), totalBytes),
    totalBytes,
    ...(Number(row.interrupted) > 0 ? { interrupted: true as const } : {}),
  };
}
