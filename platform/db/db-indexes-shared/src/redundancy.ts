import { assert } from '@platform/assert-shared/singleton';
import { sortByName } from './compare';
import {
  keyServes,
  orderColumnExtendsIndex,
  predicateServes,
} from './schema-coverage';
import type { Candidate, IndexInfo, SkippedItem } from './types';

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

function outranks(other: NamedKey, owned: NamedKey): boolean {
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

function validSchemaIndexes(indexes: readonly IndexInfo[]): IndexInfo[] {
  return indexes.filter((ix) => ix.isValid && !isReconcilable(ix));
}

export function filterSchemaCoveredCandidates(args: {
  readonly candidates: readonly Candidate[];
  readonly indexes: readonly IndexInfo[];
  readonly skipped: SkippedItem[];
}): Candidate[] {
  const nonOwned = validSchemaIndexes(args.indexes);
  if (nonOwned.length === 0) return [...args.candidates];
  const out: Candidate[] = [];
  for (const cand of args.candidates) {
    const targetCols = cand.definition.columns.map((c) => c.name);
    const covering = nonOwned.find(
      (ix) =>
        ix.table === cand.definition.table &&
        predicateServes(ix.predicate, cand.definition.predicate) &&
        keyServes(ix.columns, targetCols, cand.equalityColumns ?? 0)
    );
    if (covering !== undefined) {
      args.skipped.push({
        reason: 'covered_by_schema',
        detail: `covered by ${covering.name}`,
        candidateName: cand.name,
        queryName: cand.sourceQuery,
      });
      continue;
    }
    out.push(cand);
  }
  return out;
}

export function applyRedundancyGate(
  desired: readonly Candidate[],
  indexes: readonly IndexInfo[],
  skipped: SkippedItem[]
): Candidate[] {
  const schema = validSchemaIndexes(indexes);
  const planned = desired.map((candidate) => ({
    candidate,
    name: candidate.name,
    table: candidate.definition.table,
    columns: candidate.definition.columns.map((column) => column.name),
    predicate: candidate.definition.predicate,
  }));
  assert.ok(
    new Set(planned.map((ix) => ix.name)).size === planned.length,
    'consolidated index names must be distinct'
  );
  const kept: Candidate[] = [];
  for (const ix of planned) {
    const declared = schema.find((other) => prefixCovers(other, ix));
    const cover = declared ?? planned.find((other) => outranks(other, ix));
    if (cover === undefined) {
      kept.push(ix.candidate);
      continue;
    }
    skipped.push({
      reason:
        declared === undefined ? 'redundant_with_planned' : 'covered_by_schema',
      detail: `covered by ${cover.name}`,
      candidateName: ix.name,
      queryName: ix.candidate.sourceQuery,
    });
  }
  return kept;
}
