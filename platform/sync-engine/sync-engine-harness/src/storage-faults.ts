import type { Database } from 'bun:sqlite';
import { present } from '@platform/assert-shared/present';
import { unsafe } from '@platform/sql-shared/sql';
import { STORAGE_TAMPERS } from './catalog';
import { isClosedDatabaseError } from './invariants';
import type { BootedHarnessKernel } from './types';

export type LocalStorageTamper = (typeof STORAGE_TAMPERS)[number];

export function storageChange(table: string, set: string, condition?: string) {
  const where = condition
    ? `deleted_at IS NULL AND ${condition}`
    : 'deleted_at IS NULL';
  return {
    probe: `SELECT 1 FROM ${table} WHERE ${where} LIMIT 1`,
    update: unsafe(`UPDATE ${table} SET ${set} WHERE ${where}`),
  };
}

export type StorageChange = ReturnType<typeof storageChange>;

const CHANGES = {
  corruptCheckpoint: storageChange(
    'sync_engine_scope_meta',
    "deleted_at = '1970-01-01T00:00:00.000Z'"
  ),
  corruptQueuedArgs: storageChange(
    'sync_engine_mutations',
    "args = '__not_json__'",
    "args IS NOT '__not_json__' AND id IN (SELECT id FROM sync_engine_mutations WHERE deleted_at IS NULL LIMIT 1)"
  ),
  corruptLastHash: storageChange(
    'sync_engine_scope_meta',
    "last_hash = '__harness_corrupt_hash__'",
    "last_hash IS NOT '__harness_corrupt_hash__'"
  ),
};

function changeFor(tamper: LocalStorageTamper, domain?: StorageChange) {
  return tamper === 'flipDomainRow' ? domain : CHANGES[tamper];
}

export function tamperTargets(
  db: Database,
  domain?: StorageChange
): readonly LocalStorageTamper[] {
  try {
    return STORAGE_TAMPERS.filter((tamper) => {
      const change = changeFor(tamper, domain);
      return change !== undefined && db.query(change.probe).get() !== null;
    });
  } catch (error) {
    if (isClosedDatabaseError(error)) return [];
    throw error;
  }
}

export async function tamperClientLocalStorage(
  k: BootedHarnessKernel,
  clientId: string,
  tamper: LocalStorageTamper
): Promise<void> {
  const db = (
    k.clients.get(clientId)?.dbBundle ?? k.metas.get(clientId)?.lastDbBundle
  )?.serial;
  if (db === undefined) {
    throw new Error(`no local db to tamper for client ${clientId}`);
  }
  const change = present(
    changeFor(tamper, k.domain.tamperDomainRow),
    'flipDomainRow requires HarnessDomainPack.tamperDomainRow'
  );
  const { changes } = await db.run(change.update);
  if (changes > 0) k.faults.lastDamage = { device: clientId, tamper };
}
