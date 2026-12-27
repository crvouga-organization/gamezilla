import { assert } from '@platform/assert-shared/singleton';
import { sortByName } from './compare';
import { orderColumnExtendsIndex, predicateServes } from './schema-coverage';
import type { IndexInfo } from './types';

export type IndexKey = {
  readonly table: string;
  readonly columns: readonly string[];
  readonly predicate: string | null;
};

function trimmedColumns(columns: readonly string[]): readonly string[] {
  const at = columns.findIndex((column) => !orderColumnExtendsIndex(column));
  return at === -1 ? columns : columns.slice(0, at);
}

export function prefixCovers(cover: IndexKey, index: IndexKey): boolean {
  return (
    cover.table === index.table &&
    predicateServes(cover.predicate, index.predicate) &&
    index.columns.length <= cover.columns.length &&
    index.columns.every((column, i) => column === cover.columns[i])
  );
}

type NamedKey = IndexKey & { readonly name: string };

export function outranks(other: NamedKey, owned: NamedKey): boolean {
  return (
    other.name !== owned.name &&
    prefixCovers(other, owned) &&
    (!prefixCovers(owned, other) || other.name < owned.name)
  );
}

export function sameKey(a: IndexKey, b: IndexKey): boolean {
  return (
    a.table === b.table &&
    a.predicate === b.predicate &&
    a.columns.length === b.columns.length &&
    a.columns.every((column, i) => column === b.columns[i])
  );
}

export function compareNarrowestFirst(a: IndexKey, b: IndexKey): number {
  const trimmed =
    trimmedColumns(a.columns).length - trimmedColumns(b.columns).length;
  if (trimmed !== 0) return trimmed;
  const partialFirst =
    Number(a.predicate === null) - Number(b.predicate === null);
  if (partialFirst !== 0) return partialFirst;
  return b.columns.length - a.columns.length;
}

export function isReconcilable(index: IndexInfo): boolean {
  return index.isOwned && !index.isUnique && !index.isPrimary;
}

function isKeeper(
  index: IndexInfo,
  desiredNames: ReadonlySet<string>
): boolean {
  return (
    index.isValid && (!isReconcilable(index) || desiredNames.has(index.name))
  );
}

function servedByPrimaryKey(
  owned: IndexInfo,
  indexes: readonly IndexInfo[]
): boolean {
  return (
    trimmedColumns(owned.columns).length === 0 &&
    indexes.some(
      (other) =>
        other.isPrimary &&
        other.isValid &&
        other.table === owned.table &&
        other.columns.length === 1 &&
        other.columns[0] === owned.columns[0]
    )
  );
}

export function isOwnedRedundant(
  owned: IndexInfo,
  indexes: readonly IndexInfo[],
  desiredNames: ReadonlySet<string>
): boolean {
  assert.ok(owned.columns.length > 0, 'owned index columns required');
  if (servedByPrimaryKey(owned, indexes)) return true;
  const trimmed = { ...owned, columns: trimmedColumns(owned.columns) };
  return indexes.some((other) => {
    if (other.name === owned.name || !other.isValid) return false;
    if (isKeeper(other, desiredNames)) {
      return trimmed.columns.length > 0 && prefixCovers(other, trimmed);
    }
    return outranks(other, owned);
  });
}

export function leftoversInheriting(
  owned: IndexInfo,
  indexes: readonly IndexInfo[],
  desiredNames: ReadonlySet<string>
): readonly IndexInfo[] {
  const leftovers = indexes.filter(
    (other) => other.isValid && !isKeeper(other, desiredNames)
  );
  if (
    isOwnedRedundant(
      owned,
      indexes.filter((other) => !leftovers.includes(other)),
      desiredNames
    )
  )
    return [];
  return sortByName(
    leftovers.filter(
      (other) =>
        other.name !== owned.name &&
        prefixCovers(other, owned) &&
        !isOwnedRedundant(other, indexes, desiredNames)
    )
  );
}

export function shadowsKeptIndex(
  owned: IndexInfo,
  indexes: readonly IndexInfo[],
  desiredNames: ReadonlySet<string>
): boolean {
  return indexes.some(
    (other) =>
      other.name !== owned.name &&
      isKeeper(other, desiredNames) &&
      other.columns.length > 0 &&
      other.table === owned.table &&
      predicateServes(other.predicate, owned.predicate) &&
      prefixCovers({ ...owned, predicate: null }, other)
  );
}
