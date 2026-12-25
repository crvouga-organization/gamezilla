import { hotAssert } from '@platform/assert-shared/hot-asserts';
import { assert } from '@platform/assert-shared/singleton';
import type { Keyword } from '@platform/keyword-shared/keyword';
import { assertNamespacedKeyword } from '@platform/keyword-shared/keyword';
import {
  assertKvRecord,
  parseKvRecordFromUnknown,
} from '@platform/kv-shared/assert-kv-record';
import type { Kv, KvRecord } from '@platform/kv-shared/interface';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';

function assertKvKey(key: string): asserts key is Keyword {
  assertNamespacedKeyword(hotAssert(), key);
}

export class KvImplPostgresTx implements Kv {
  constructor(
    private readonly db: SqlClient,
    private readonly now: () => number
  ) {}

  async get(key: Keyword): Promise<KvRecord | null> {
    assertKvKey(key);
    const rows = await this.db.query(
      sql<{ value: unknown }>`
        SELECT value FROM kv
        WHERE key = ${key} AND deleted_at IS NULL`
    );
    const first = rows[0];
    if (first === null || first === undefined) return null;
    return parseKvRecordFromUnknown(
      hotAssert(),
      first.value,
      'kv postgres tx get'
    );
  }

  async put(key: Keyword, value: KvRecord): Promise<void> {
    assertKvKey(key);
    assertKvRecord(hotAssert(), value, 'kv postgres tx put');
    const iso = new Date(this.now()).toISOString();
    const payload = JSON.stringify(value);
    await this.db.run(
      sql<void>`
        INSERT INTO kv (id, key, value, created_at, updated_at, deleted_at)
        VALUES (${key}, ${key}, ${payload}, ${iso}, ${iso}, ${null})
        ON CONFLICT (id) DO UPDATE
        SET value = excluded.value, updated_at = excluded.updated_at, deleted_at = NULL`
    );
  }

  async zap(key: Keyword): Promise<void> {
    assertKvKey(key);
    const iso = new Date(this.now()).toISOString();
    await this.db.run(
      sql<void>`
        UPDATE kv
        SET deleted_at = ${iso}, updated_at = ${iso}
        WHERE key = ${key} AND deleted_at IS NULL`
    );
  }

  async tx<T>(_fn: (tx: Kv) => Promise<T>): Promise<T> {
    assert.fail('KvImplPostgres: nested transaction');
  }
}
