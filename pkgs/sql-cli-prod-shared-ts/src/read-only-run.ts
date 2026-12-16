import {
  PROD_SQL_STATEMENT_TIMEOUT_MS,
  type ProdSqlRequest,
  type ProdSqlResult,
} from './protocol';

export type ReadOnlySession = {
  readonly query: (
    text: string,
    options?: { readonly singleStatement: boolean }
  ) => Promise<{
    readonly columns: readonly string[];
    readonly rows: readonly (readonly unknown[])[];
  }>;
};

const USER_SCHEMAS = `n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg_temp%'
  AND n.nspname NOT LIKE 'pg_toast%'`;

const CAN_WRITE = `
  SELECT r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
    OR r.rolbypassrls
    OR EXISTS (
      SELECT 1
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
        AND ${USER_SCHEMAS}
        AND (has_table_privilege(c.oid, 'INSERT')
          OR has_table_privilege(c.oid, 'UPDATE')
          OR has_table_privilege(c.oid, 'DELETE')
          OR has_table_privilege(c.oid, 'TRUNCATE'))
    )
    OR EXISTS (
      SELECT 1
      FROM pg_namespace n
      WHERE ${USER_SCHEMAS}
        AND has_schema_privilege(n.oid, 'CREATE')
    ) AS can_write
  FROM pg_roles r
  WHERE r.rolname = current_user
`;

export const WRITABLE_ROLE =
  'REFUSED: the database URL this runner was given can write. No query was run. Point OBS_READONLY_DATABASE_URL at the SELECT-only obs_read role and rotate the exposed credential.';

async function unsafeReason(session: ReadOnlySession): Promise<string | null> {
  const role = await session.query(CAN_WRITE);
  if (role.rows[0]?.[0] !== false) return WRITABLE_ROLE;
  const transaction = await session.query('SHOW transaction_read_only');
  if (transaction.rows[0]?.[0] !== 'on')
    return 'REFUSED: the transaction is not read-only. No query was run.';
  return null;
}

async function refusal(session: ReadOnlySession): Promise<string | null> {
  try {
    return await unsafeReason(session);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return `REFUSED: could not prove the database role is read-only (${message}). No query was run.`;
  }
}

export async function runReadOnly(
  session: ReadOnlySession,
  request: ProdSqlRequest,
  now: () => number
): Promise<ProdSqlResult> {
  const started = now();
  await session.query('BEGIN TRANSACTION READ ONLY');
  try {
    await session.query(
      `SET LOCAL statement_timeout = ${PROD_SQL_STATEMENT_TIMEOUT_MS}`
    );
    await session.query("SET LOCAL lock_timeout = '2s'");
    const refused = await refusal(session);
    if (refused !== null) return { ok: false, error: refused, refused: true };
    const result = await session.query(request.sql, { singleStatement: true });
    return {
      ok: true,
      columns: result.columns,
      rows: result.rows.slice(0, request.maxRows).map(jsonRow),
      truncated: result.rows.length > request.maxRows,
      elapsedMs: now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      refused: false,
    };
  } finally {
    await session.query('ROLLBACK').catch(() => undefined);
  }
}

function jsonRow(row: readonly unknown[]): unknown[] {
  return row.map(jsonValue);
}

function jsonValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Uint8Array)
    return `\\x${Buffer.from(value).toString('hex')}`;
  return value;
}
