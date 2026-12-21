import { createHash } from 'node:crypto';
import { RecoverAccountData } from '@libs/account-privacy-server-ts/recover-account-data';
import { APP } from '@libs/runtime-shared-ts/app-subs';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import { MANAGED_IMPLICIT_COLUMN_NAMES } from '@pkgs/db-schema-root-shared-ts/types';
import {
  readObjectBytes,
  writeUtf8,
} from '@pkgs/object-store-root-shared-ts/helpers';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type {
  SqlClient,
  SqlTx,
} from '@pkgs/sql-client-root-shared-ts/interface';
import type { Value } from '@pkgs/sql-root-shared-ts/sql';
import sql, { bulk, ident, join } from '@pkgs/sql-root-shared-ts/sql';
import {
  mapSqlPerTable,
  runSqlChunks,
} from '@pkgs/sql-root-shared-ts/sql-batches';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';

type RecoveryCopy = Readonly<Record<string, readonly Record<string, Value>[]>>;
const JOURNALS = new Set([
  'profile_account_privacy',
  'profile_deletion_receipts',
  'profile_legal_preservations',
  'billing_payment_evidence',
  'billing_account_closures',
]);
const RECOVERY_TABLES = APP.tableNames.filter((table) => !JOURNALS.has(table));
const SCHEMA = APP.schema.snapshot();
type ColumnSet = 'physical' | 'active';
const RESTORE_BATCH_SIZE = 128;
const COPY_VERSION = 1;

function recoveryDigest(key: string, tables: RecoveryCopy): string {
  return createHash('sha256')
    .update(JSON.stringify(['app-recovery', COPY_VERSION, key]))
    .update(JSON.stringify(tables))
    .digest('hex');
}

function verifiedCopy(
  key: string,
  stored: unknown,
  pin: [] | [trustedSha256: string]
): RecoveryCopy {
  if (!isRecord(stored)) throw new Error('Recovery copy is malformed');
  const { $integrity, ...tables } = stored;
  if (!isRecoveryCopy(tables)) throw new Error('Recovery copy is malformed');
  if ($integrity === undefined)
    throw new Error(
      'Legacy recovery requires an independently trusted SHA-256 digest'
    );
  if (
    !isRecord($integrity) ||
    Object.keys($integrity).length !== 2 ||
    $integrity['version'] !== COPY_VERSION ||
    $integrity['sha256'] !== recoveryDigest(key, tables) ||
    (pin.length === 1 && pin[0] !== $integrity['sha256'])
  )
    throw new Error('Recovery copy failed integrity verification');
  return tables;
}

export class AppRecovery {
  constructor(
    private readonly db: SqlClient,
    private readonly ports: {
      readonly rooms: RoomServicePort;
      readonly clock: Clock;
      readonly createId: CreateId;
      readonly objectStore: ObjectStore;
    }
  ) {}
  async save(key: string): Promise<string> {
    const entries = await this.db.transaction(
      (tx) =>
        mapSqlPerTable(
          RECOVERY_TABLES,
          async (table) =>
            [
              table,
              await tx.query(
                sql<Record<string, Value>>`SELECT * FROM ${ident(table)}`
              ),
            ] as const
        ),
      'read-only-snapshot'
    );
    const source: RecoveryCopy = Object.fromEntries(entries);
    if (!isRecoveryCopy(source, 'physical'))
      throw new Error('Recovery source differs from the declared schema');
    const copy = withoutRetiredFields(source);
    const sha256 = recoveryDigest(key, copy);
    await writeUtf8(
      this.ports.objectStore,
      `recovery/${key}.json`,
      JSON.stringify({
        ...copy,
        $integrity: {
          version: COPY_VERSION,
          sha256,
        },
      }),
      'application/json'
    );
    return sha256;
  }
  private async read(key: string): Promise<Uint8Array> {
    const bytes = await readObjectBytes(
      this.ports.objectStore,
      `recovery/${key}.json`
    );
    if (bytes === null) throw new Error('Recovery copy is unavailable');
    return bytes;
  }

  async recover(
    key: string,
    ...pin: [] | [trustedSha256: string]
  ): Promise<void> {
    const bytes = await this.read(key);
    const stored: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    );
    await this.restore(verifiedCopy(key, stored, pin));
  }

  async recoverLegacy(key: string, trustedSha256: string): Promise<void> {
    const bytes = await this.read(key);
    if (createHash('sha256').update(bytes).digest('hex') !== trustedSha256)
      throw new Error('Legacy recovery copy failed integrity verification');
    const copy: unknown = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    );
    if (isRecoveryCopy(copy)) return this.restore(copy);
    if (!isRecoveryCopy(copy, 'physical'))
      throw new Error('Legacy recovery copy is malformed');
    await this.restore(withoutRetiredFields(copy));
  }

  private async restore(copy: RecoveryCopy): Promise<void> {
    const protection = new RecoverAccountData(this.db, {
      ...this.ports,
      contributions: APP.accountPrivacy,
    });
    await protection.execute(async (tx) => {
      await mapSqlPerTable(RECOVERY_TABLES, (table) =>
        restoreTable(tx, table, copy[table] ?? [])
      );
    });
  }
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withoutRetiredFields(source: RecoveryCopy): RecoveryCopy {
  return Object.fromEntries(
    Object.entries(source).map(([table, rows]) => {
      const retired = SCHEMA.retiredColumns[table];
      if (!retired) return [table, rows] as const;
      const activeRows = rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(([name]) => !Object.hasOwn(retired, name))
        )
      );
      return [table, activeRows] as const;
    })
  );
}

function recoveryColumns(
  table: string,
  shape: ColumnSet
): readonly string[] | null {
  const declared = SCHEMA.tables[table];
  if (!declared) return null;
  const columns = [...MANAGED_IMPLICIT_COLUMN_NAMES, ...Object.keys(declared)];
  if (shape === 'physical')
    columns.push(...Object.keys(SCHEMA.retiredColumns[table] ?? {}));
  return columns;
}

function isRecoveryTable(
  table: string,
  rows: unknown,
  shape: ColumnSet
): boolean {
  const columns = recoveryColumns(table, shape);
  if (!columns || !Array.isArray(rows)) return false;
  const ids = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row)) return false;
    const id = row['id'];
    if (typeof id !== 'string' || id.length === 0 || ids.has(id)) return false;
    ids.add(id);
    if (
      Object.keys(row).length !== columns.length ||
      !columns.every((column) => Object.hasOwn(row, column))
    )
      return false;
  }
  return true;
}

function isRecoveryCopy(
  value: unknown,
  shape: ColumnSet = 'active'
): value is RecoveryCopy {
  return (
    isRecord(value) &&
    Object.keys(value).length === RECOVERY_TABLES.length &&
    RECOVERY_TABLES.every((table) =>
      isRecoveryTable(table, value[table], shape)
    )
  );
}

async function restoreTable(
  tx: SqlTx,
  table: string,
  rows: readonly Record<string, Value>[]
): Promise<void> {
  const first = rows[0];
  if (first === undefined) return;
  const columns = Object.keys(first);
  const updates = columns
    .filter((column) => column !== 'id')
    .map((column) => sql`${ident(column)} = excluded.${ident(column)}`);
  const conflict =
    updates.length === 0
      ? sql`DO NOTHING`
      : sql`DO UPDATE SET ${join(updates)}`;
  await runSqlChunks(rows, RESTORE_BATCH_SIZE, async (chunk) => {
    const values = chunk.map((row) => columns.map((column) => row[column]));
    await tx.run(
      sql`INSERT INTO ${ident(table)} (${join(columns.map(ident))}) VALUES ${bulk(values)} ON CONFLICT (id) ${conflict}`
    );
  });
}
