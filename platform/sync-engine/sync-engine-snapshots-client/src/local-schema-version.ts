import type { SqlClient } from '@platform/sql-client-shared/interface';
import { unsafe } from '@platform/sql-shared/sql';

export const SCHEMA_EPOCH = 12;
export const VERSION_STRIDE = 1_000;

export function getLocalSchemaTargetVersion(
  schemaEpoch: number = SCHEMA_EPOCH
): number {
  return schemaEpoch * VERSION_STRIDE;
}

export async function readSchemaVersion(db: SqlClient): Promise<string> {
  const [row] = await db.query(
    unsafe<{ schema_version: number }>('PRAGMA schema_version')
  );
  return String(row?.schema_version ?? 'unknown');
}
