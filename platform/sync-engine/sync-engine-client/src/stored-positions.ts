import type { Timers } from '@platform/clock-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql, { join } from '@platform/sql-shared/sql';
import { runSqlChunks } from '@platform/sql-shared/sql-batches';
import type { RecalledList } from '@platform/sync-engine-snapshots-client/list-positions';
import { readSchemaVersion } from '@platform/sync-engine-snapshots-client/local-schema-version';
import type { ListChecks, ListOnDevice } from './list-checks';

const MOST_RECORDS_READ = 1_000;
const RECORDS_PER_WRITE = 300;

type StoredRecord = {
  readonly name: string;
  readonly code: string;
  readonly at: number;
  readonly topics: Readonly<Record<string, string>>;
};

export type StoredPositions = {
  readonly schemaVersion: string;
  readonly lists: readonly RecalledList[];
  readonly onDevice: readonly ListOnDevice[];
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredRecord(value: unknown): value is StoredRecord {
  return (
    isRecord(value) &&
    typeof value['name'] === 'string' &&
    typeof value['code'] === 'string' &&
    typeof value['at'] === 'number' &&
    isRecord(value['topics']) &&
    Object.values(value['topics']).every((n) => /^\d+$/.test(String(n)))
  );
}

function parseRecord(stored: string): StoredRecord | null {
  try {
    const value: unknown = JSON.parse(stored);
    return isStoredRecord(value) ? value : null;
  } catch {
    return null;
  }
}

async function readListsOnDevice(
  db: SqlClient
): Promise<readonly ListOnDevice[]> {
  const rows = await db.query(sql<{ scope_hash: string; validated_at: string }>`
    SELECT scope_hash, validated_at FROM sync_engine_query_snapshots
    WHERE state = ${'present'} AND validated_at IS NOT NULL
      AND deleted_at IS NULL
    ORDER BY validated_at DESC, scope_hash
    LIMIT ${MOST_RECORDS_READ}
  `);
  return rows.map(({ scope_hash: scope, validated_at: at }) => ({
    scope,
    validatedAtMs: Date.parse(at),
  }));
}

export async function readStoredPositions(
  db: SqlClient
): Promise<StoredPositions> {
  const [schemaVersion, onDevice, rows] = await Promise.all([
    readSchemaVersion(db),
    readListsOnDevice(db),
    db.query(sql<{ scope_hash: string; last_positions: string }>`
      SELECT scope_hash, last_positions FROM sync_engine_scope_meta
      WHERE last_positions IS NOT NULL
      ORDER BY updated_at DESC, scope_hash
      LIMIT ${MOST_RECORDS_READ}
    `),
  ]);
  const lists = rows.flatMap(
    ({ scope_hash: scope, last_positions: stored }) => {
      const record = parseRecord(stored);
      if (record === null) return [];
      const { name, code, at: answeredAtMs, topics } = record;
      const numbers = new Map(Object.entries(topics));
      return [{ scope, name, code, answeredAtMs, numbers }];
    }
  );
  return { schemaVersion, lists, onDevice };
}

function storedForm(record: RecalledList): string {
  const { name, code, answeredAtMs: at, numbers } = record;
  const topics = Object.fromEntries(numbers);
  return JSON.stringify({ name, code, at, topics } satisfies StoredRecord);
}

export async function writeStoredPositions(
  db: SqlClient,
  records: readonly RecalledList[]
): Promise<void> {
  await runSqlChunks(records, RECORDS_PER_WRITE, async (chunk) => {
    const cases = chunk.map(
      (record) => sql`WHEN ${record.scope} THEN ${storedForm(record)}`
    );
    await db.run(sql`
      UPDATE sync_engine_scope_meta
      SET last_positions = CASE scope_hash ${join(cases, ' ')} END
      WHERE scope_hash IN (${join(chunk.map((record) => sql`${record.scope}`))})
    `);
  });
}

const KEPT_AFTER_MS = 5_000;

export type PositionKeeper = {
  readonly changed: () => void;
  readonly recall: () => Promise<void>;
  readonly save: () => Promise<void>;
};

export function createPositionKeeper(options: {
  readonly db: SqlClient;
  readonly timers: Timers;
  readonly checks: () => Pick<ListChecks, 'positions' | 'recall' | 'recordOf'>;
  readonly keepsThem: () => boolean;
  readonly onError: (error: unknown) => void;
}): PositionKeeper {
  let timer: unknown = null;
  const save = async (): Promise<void> => {
    if (timer !== null) options.timers.clearTimeout(timer);
    timer = null;
    const checks = options.checks();
    const scopes = checks.positions.takeUnsaved();
    if (scopes.length === 0 || !options.keepsThem()) return;
    try {
      await options.db.transaction(async (tx) => {
        const records = scopes.flatMap((scope) => {
          const record = checks.recordOf(scope);
          return record === null ? [] : [record];
        });
        await writeStoredPositions(tx, records);
      });
    } catch (error) {
      options.onError(error);
    }
  };
  return {
    save,
    changed: () => {
      timer ??= options.timers.setTimeout(() => void save(), KEPT_AFTER_MS);
    },
    recall: async () => {
      try {
        options.checks().recall(await readStoredPositions(options.db));
      } catch (error) {
        options.onError(error);
      }
    },
  };
}
