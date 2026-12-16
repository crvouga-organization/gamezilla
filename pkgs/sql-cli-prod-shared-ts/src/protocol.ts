export const PROD_SQL_MAX_SQL_CHARS = 32_000;
export const PROD_SQL_DEFAULT_ROWS = 1_000;
export const PROD_SQL_MAX_ROWS = 20_000;
export const PROD_SQL_STATEMENT_TIMEOUT_MS = 30_000;

export type ProdSqlRequest = {
  readonly v: 1;
  readonly sql: string;
  readonly maxRows: number;
  readonly reply: string;
};

export type ProdSqlResult =
  | {
      readonly ok: true;
      readonly columns: readonly string[];
      readonly rows: readonly (readonly unknown[])[];
      readonly truncated: boolean;
      readonly elapsedMs: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly refused: boolean;
    };

export function prodSqlRequest(input: {
  readonly sql: string;
  readonly maxRows?: number | undefined;
  readonly reply: string;
}): ProdSqlRequest {
  const sql = input.sql.trim();
  if (sql.length === 0) throw new Error('Give one SQL statement to run.');
  if (sql.length > PROD_SQL_MAX_SQL_CHARS)
    throw new Error(`SQL is longer than ${PROD_SQL_MAX_SQL_CHARS} characters.`);
  const maxRows = input.maxRows ?? PROD_SQL_DEFAULT_ROWS;
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > PROD_SQL_MAX_ROWS)
    throw new Error(`max rows must be between 1 and ${PROD_SQL_MAX_ROWS}.`);
  return { v: 1, sql, maxRows, reply: input.reply };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function record(text: string, what: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw new Error(`Malformed ${what}`);
  return value;
}

export function parseProdSqlRequest(text: string): ProdSqlRequest {
  const fields = record(text, 'request');
  const { v, sql, maxRows, reply } = fields;
  if (
    v !== 1 ||
    typeof sql !== 'string' ||
    typeof maxRows !== 'number' ||
    typeof reply !== 'string'
  )
    throw new Error('Malformed request');
  return prodSqlRequest({ sql, maxRows, reply });
}

export function parseProdSqlResult(text: string): ProdSqlResult {
  const fields = record(text, 'result');
  const { ok, error, refused, columns, rows, truncated, elapsedMs } = fields;
  if (ok === false && typeof error === 'string')
    return { ok: false, error, refused: refused === true };
  if (
    ok !== true ||
    !Array.isArray(columns) ||
    !Array.isArray(rows) ||
    typeof truncated !== 'boolean' ||
    typeof elapsedMs !== 'number'
  )
    throw new Error('Malformed result');
  return {
    ok: true,
    columns: columns.map(String),
    rows: rows.filter(Array.isArray),
    truncated,
    elapsedMs,
  };
}
