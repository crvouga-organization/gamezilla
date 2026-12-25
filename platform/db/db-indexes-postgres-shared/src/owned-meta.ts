import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { sortByName } from '@platform/db-indexes-shared/compare';
import { isOwnedName } from '@platform/db-indexes-shared/naming';
import type { OwnedMeta } from '@platform/db-indexes-shared/types';
import { asOwnedIndexName } from '@platform/db-indexes-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { quotePgIdent } from '@platform/sql-client-shared/postgres-db-scope';
import { unsafe } from '@platform/sql-shared/sql';

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function commentMetaFromRecord(
  value: unknown,
  payload: string
): OwnedMeta | null {
  if (typeof value !== 'object' || value === null || !('name' in value)) {
    return null;
  }
  const name = value.name;
  if (typeof name !== 'string' || !isOwnedName(name)) return null;
  return {
    name: asOwnedIndexName(name),
    deprecatedAt: numberOrNull(Reflect.get(value, 'deprecatedAt')),
    usageAtDeprecation: numberOrNull(Reflect.get(value, 'usageAtDeprecation')),
    usageEpoch: stringOrNull(Reflect.get(value, 'usageEpoch')),
    payload,
  };
}

function parseCommentMeta(comment: string | null): OwnedMeta | null {
  if (comment == null || comment.length === 0) return null;
  try {
    return commentMetaFromRecord(JSON.parse(comment), comment);
  } catch {
    return null;
  }
}

export async function readOwnedMeta(client: SqlClient): Promise<OwnedMeta[]> {
  const rows = await client.query(
    unsafe<{ indexname: string; description: string | null }>(`
      SELECT i.relname AS indexname, d.description
      FROM pg_class i
      JOIN pg_index ix ON ix.indexrelid = i.oid
      JOIN pg_namespace n ON n.oid = i.relnamespace
      LEFT JOIN pg_description d
        ON d.objoid = i.oid AND d.classoid = 'pg_class'::regclass AND d.objsubid = 0
      WHERE n.nspname = current_schema() AND i.relname LIKE 'autoidx_%'
      ORDER BY i.relname
    `)
  );
  const out: OwnedMeta[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = present(rows[i], 'rows[i]');
    if (!isOwnedName(r.indexname)) continue;
    const parsed = parseCommentMeta(r.description);
    if (parsed?.name === r.indexname) {
      out.push(parsed);
    } else {
      out.push({
        name: asOwnedIndexName(r.indexname),
        deprecatedAt: null,
        usageAtDeprecation: null,
        payload: r.description ?? '{}',
      });
    }
  }
  return sortByName(out);
}

function isMissingRelation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (('code' in err && err.code === '42P01') ||
      ('errno' in err && err.errno === '42P01'))
  );
}

export async function writeOwnedMeta(
  client: SqlClient,
  m: OwnedMeta
): Promise<void> {
  assert.ok(isOwnedName(m.name), 'writeOwnedMeta: owned');
  const clear = m.payload.length === 0 && m.deprecatedAt == null;
  const rows = await client.query(
    unsafe<{ nspname: string | null }>('SELECT current_schema() AS nspname')
  );
  const schema = rows[0]?.nspname;
  if (clear && schema == null) return;
  const index = `${quotePgIdent(present(schema, 'current schema'))}.${quotePgIdent(m.name)}`;
  if (clear) {
    try {
      await client.run(unsafe(`COMMENT ON INDEX ${index} IS NULL`));
    } catch (err) {
      if (!isMissingRelation(err)) throw err;
    }
    return;
  }
  const payload = JSON.stringify({
    name: m.name,
    deprecatedAt: m.deprecatedAt,
    usageAtDeprecation: m.usageAtDeprecation,
    usageEpoch: m.usageEpoch ?? null,
  });
  await client.run(
    unsafe(`COMMENT ON INDEX ${index} IS '${payload.replace(/'/g, "''")}'`)
  );
}
