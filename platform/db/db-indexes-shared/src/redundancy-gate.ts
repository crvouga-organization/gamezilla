import { assert } from '@platform/assert-shared/singleton';
import { isReconcilable, outranks, prefixCovers } from './redundancy';
import { keyServes, predicateServes } from './schema-coverage';
import type { Candidate, IndexInfo, SkippedItem } from './types';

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
