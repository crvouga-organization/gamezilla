import { Database } from 'bun:sqlite';
import type {
  EncodedSqlParam,
  NativeSqliteExecuteResult,
  NativeSqlitePlugin,
} from '../src/wall-capacitor-sqlite';

function isEncodedParam(value: unknown): value is EncodedSqlParam {
  return (
    typeof value === 'object' &&
    value !== null &&
    't' in value &&
    typeof value.t === 'string'
  );
}

function decodeParams(
  json: string
): readonly (null | number | string | Uint8Array)[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('Expected param array');
  return parsed.map((item) => {
    if (!isEncodedParam(item)) throw new Error('Invalid encoded SQL param');
    switch (item.t) {
      case 'n':
        return null;
      case 'i':
      case 'd':
        return item.v;
      case 's':
        return item.v;
      case 'u':
        return new Uint8Array(Buffer.from(item.v, 'base64'));
    }
  });
}

function encodeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] =
      v instanceof Uint8Array
        ? { __nativeBlob: Buffer.from(v).toString('base64') }
        : v;
  }
  return out;
}

type Statement = {
  readonly text: string;
  readonly paramsJson: string;
  readonly mode: 'query' | 'run';
};

function executeOnDb(
  db: Database,
  { text, paramsJson, mode }: Statement
): NativeSqliteExecuteResult {
  const params = decodeParams(paramsJson);
  if (mode === 'query') {
    const rawRows = db.query(text).all(...params);
    const rows = rawRows.map((row) =>
      typeof row === 'object' && row !== null
        ? encodeRow(Object.fromEntries(Object.entries(row)))
        : row
    );
    return { rows };
  }
  if (params.length === 0 && text.includes(';')) {
    db.exec(text);
    return { changes: 0, lastInsertRowid: 0 };
  }
  const res = db.query(text).run(...params);
  return { changes: res.changes, lastInsertRowid: Number(res.lastInsertRowid) };
}

const endsTheTransaction = ({ text }: Statement): boolean =>
  text === 'COMMIT' || text === 'ROLLBACK';

const goesBack = ({ text }: Statement): boolean =>
  text.startsWith('ROLLBACK TO ');

function executeInFailedTransaction(
  db: Database,
  statement: Statement,
  failed: Set<Database>
): NativeSqliteExecuteResult {
  const ends = endsTheTransaction(statement);
  if (!ends && !goesBack(statement))
    throw new Error('An earlier statement of this transaction failed');
  failed.delete(db);
  return execute(
    db,
    ends ? { ...statement, text: 'ROLLBACK' } : statement,
    failed
  );
}

function execute(
  db: Database,
  statement: Statement,
  failed: Set<Database>
): NativeSqliteExecuteResult {
  const wasInTransaction = db.inTransaction;
  try {
    return executeOnDb(db, statement);
  } catch (error: unknown) {
    const isOpen = endsTheTransaction(statement)
      ? db.inTransaction
      : wasInTransaction;
    if (isOpen) failed.add(db);
    throw error;
  }
}

export function createFakeNativePlugin(): NativeSqlitePlugin {
  const dbs = new Map<string, Database>();
  const failed = new Set<Database>();
  const closed = new Set<string>();
  const openDb = (dbName: string): Database => {
    const existing = dbs.get(dbName);
    if (existing !== undefined) return existing;
    const db = new Database(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    dbs.set(dbName, db);
    return db;
  };
  return {
    async open({ dbName }) {
      openDb(dbName);
      closed.delete(dbName);
      return { ok: true };
    },
    async close({ dbName }) {
      if (dbs.has(dbName)) closed.add(dbName);
      return { ok: true };
    },
    async reset({ dbName }) {
      dbs.get(dbName)?.close();
      dbs.delete(dbName);
      closed.delete(dbName);
      openDb(dbName);
      return { ok: true };
    },
    async execute({ dbName, sql: text, paramsJson, mode }) {
      const db = dbs.get(dbName);
      if (db === undefined || closed.has(dbName))
        throw new Error(`Database not open: ${dbName}`);
      return failed.has(db)
        ? executeInFailedTransaction(db, { text, paramsJson, mode }, failed)
        : execute(db, { text, paramsJson, mode }, failed);
    },
  };
}
