import { getRequestReadScope } from '@pkgs/sql-client-root-shared-ts/statement-cache';

type Seal = (tx: object) => void;

const SEALS = new WeakMap<object, Seal>();
const TABLES = new WeakMap<object, Set<string>>();

function scopeOf(tx: object): object | undefined {
  return getRequestReadScope(tx);
}

export function bindSaveWaveSeal(tx: object, seal: Seal): void {
  const scope = scopeOf(tx);
  if (scope === undefined) return;
  SEALS.set(scope, seal);
}

export function noteSaveWaveTable(tx: object, table: string): void {
  const scope = scopeOf(tx);
  if (scope === undefined) return;
  const existing = TABLES.get(scope);
  if (existing === undefined) TABLES.set(scope, new Set([table]));
  else existing.add(table);
}

export function saveWaveTables(tx: object): readonly string[] {
  const scope = scopeOf(tx);
  if (scope === undefined) return [];
  return [...(TABLES.get(scope) ?? [])];
}

export function finishWriteWave<T>(
  tx: object,
  pending: Promise<T>
): Promise<T> {
  const scope = scopeOf(tx);
  if (scope !== undefined) SEALS.get(scope)?.(tx);
  return pending;
}
