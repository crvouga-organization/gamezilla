import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import type { NarrateSpan } from '@pkgs/observability-root-shared-ts/narrate';
import {
  allOf,
  failed,
  named,
  slowerThan,
} from '@pkgs/observability-root-shared-ts/span-filter';
import { summarizeTraceSpans } from './load-trace-diagnostics';
import { safeName, secondsBefore } from './production-diagnostics';

const sampleLimit = 5;
const slowStatementLimit = 25;
const slowThresholdMs = 50;
const tableLimit = 12;
const maxAncestorDepth = 32;
const storageWindows = [1800, 3600, 86_400] as const;
const routePattern = /^\/api\/[a-z0-9_:/-]{0,60}$/i;
const tablePattern =
  /\b(?:from|into|update|join)\s+(?:[a-z_][a-z0-9_]{0,62}\.)?"?([a-z_][a-z0-9_]{0,62})"?\b/gi;
const materializedCtePattern = /\bas\s+materialized\s*\(/gi;
const skippedTableKeywords = new Set(['only', 'lateral']);

const failureKinds = [
  ['serialization', /could not serialize|serialization failure|40001/i],
  ['deadlock', /deadlock detected|40P01/i],
  ['aborted-transaction', /current transaction is aborted|25P02/i],
  ['unique-violation', /duplicate key value|23505/i],
  ['timeout', /timeout|timed out|canceling statement|57014/i],
  ['connection', /connection|socket|terminated|ECONN|closed/i],
] as const;

const storageConditions = {
  slow: allOf(named('db.query'), slowerThan(slowThresholdMs)),
  error: allOf(named('db.query'), failed),
} as const;

export const storageTraceSources = ['slow', 'error'] as const;

export function storageQueries(end: number) {
  return storageTraceSources.flatMap((source) =>
    storageWindows.map((seconds) => ({
      source,
      seconds,
      window: secondsBefore(end, seconds),
      filter: storageConditions[source],
    }))
  );
}

type TraceHit = {
  readonly id: string;
  readonly startTimeUnixNano: string | null;
  readonly durationMs: number | null;
};

type TraceWindow = {
  readonly seconds: number;
  readonly traces: readonly TraceHit[];
};

function compareNanoDesc(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (a.length !== b.length) return b.length - a.length;
  return b.localeCompare(a, 'en');
}

export function recentStorageTraceIds(
  windows: readonly TraceWindow[]
): string[] {
  const orderedWindows = [...windows].sort((a, b) => a.seconds - b.seconds);
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const window of orderedWindows) {
    const newest = [...window.traces].sort(
      (a, b) =>
        compareNanoDesc(a.startTimeUnixNano, b.startTimeUnixNano) ||
        (b.durationMs ?? 0) - (a.durationMs ?? 0)
    );
    for (const hit of newest) {
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      picked.push(hit.id);
      if (picked.length >= sampleLimit) return picked;
    }
  }
  return picked;
}

function tablesOf(statement: unknown): string[] {
  if (typeof statement !== 'string') return [];
  const tables: string[] = [];
  const seen = new Set<string>();
  for (const match of statement.matchAll(tablePattern)) {
    const candidate = safeName(match[1]);
    if (candidate === null) continue;
    const lowered = candidate.toLowerCase();
    if (skippedTableKeywords.has(lowered) || seen.has(lowered)) continue;
    seen.add(lowered);
    tables.push(candidate);
    if (tables.length >= tableLimit) break;
  }
  return tables;
}

function materializedCteCount(statement: unknown): number {
  if (typeof statement !== 'string') return 0;
  let count = 0;
  for (const _ of statement.matchAll(materializedCtePattern)) count += 1;
  return count;
}

function isInsideTransaction(
  span: NarrateSpan,
  byId: ReadonlyMap<string, NarrateSpan>
): boolean {
  let parentId = span.parentSpanId;
  for (
    let depth = 0;
    depth < maxAncestorDepth && parentId !== undefined;
    depth += 1
  ) {
    const parent = byId.get(parentId);
    if (parent === undefined) return false;
    if (parent.name === 'db.transaction') return true;
    parentId = parent.parentSpanId;
  }
  return false;
}

function countOverlappingQueries(
  target: NarrateSpan,
  targetIndex: number,
  queries: readonly NarrateSpan[]
): number {
  const targetStart = target.startTimeMs;
  const targetEnd = targetStart + target.durationMs;
  let overlaps = 0;
  for (let index = 0; index < queries.length; index += 1) {
    if (index === targetIndex) continue;
    const other = queries[index];
    if (other === undefined) continue;
    const otherStart = other.startTimeMs;
    const otherEnd = otherStart + other.durationMs;
    if (otherStart < targetEnd && otherEnd > targetStart) overlaps += 1;
  }
  return overlaps;
}

export function failureKindOf(message: unknown): string | null {
  if (typeof message !== 'string') return null;
  for (const [kind, pattern] of failureKinds) {
    if (pattern.test(message)) return kind;
  }
  return 'other';
}

function summarizeSlowStatement(args: {
  readonly span: NarrateSpan;
  readonly index: number;
  readonly queries: readonly NarrateSpan[];
  readonly byId: ReadonlyMap<string, NarrateSpan>;
  readonly startedAtMs: number;
}) {
  const { span, index, queries, byId, startedAtMs } = args;
  const queryText = span.attributes[ATTR.DB_QUERY_TEXT];
  const operation = safeName(span.attributes[ATTR.DB_OPERATION_NAME]);
  const tables = tablesOf(queryText);
  const cteCount = materializedCteCount(queryText);
  const inTransaction = isInsideTransaction(span, byId);
  const failure =
    span.status === 'error' ? failureKindOf(span.statusMessage) : null;
  return {
    offsetMs: Math.round(span.startTimeMs - startedAtMs),
    durationMs: Math.round(span.durationMs),
    ...(span.status === 'error' ? { failed: true } : {}),
    ...(failure === null ? {} : { failure }),
    ...(operation === null ? {} : { operation }),
    ...(tables[0] === undefined ? {} : { table: tables[0] }),
    ...(tables.length > 1 ? { tables } : {}),
    ...(cteCount > 0 ? { cteCount } : {}),
    overlappingQueries: countOverlappingQueries(span, index, queries),
    ...(inTransaction ? { inTransaction: true } : {}),
  };
}

function traceRoute(spans: readonly NarrateSpan[]): string | null {
  for (const span of spans) {
    const path = span.attributes[ATTR.HTTP_ROUTE];
    if (typeof path === 'string' && routePattern.test(path)) return path;
  }
  return null;
}

export function summarizeStorageTrace(traceSpans: readonly NarrateSpan[]) {
  const spans = [...traceSpans].sort((a, b) => a.startTimeMs - b.startTimeMs);
  const startedAtMs = spans[0]?.startTimeMs ?? 0;
  const endedAtMs = spans.reduce(
    (max, span) => Math.max(max, span.startTimeMs + span.durationMs),
    startedAtMs
  );
  const rootSpan =
    spans.find((span) => span.parentSpanId === undefined) ?? spans[0];
  const route = traceRoute(spans);
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const queries = spans.filter((span) => span.name === 'db.query');
  const slow = queries
    .map((span, index) => ({ span, index }))
    .filter(
      ({ span }) => span.durationMs > slowThresholdMs || span.status === 'error'
    )
    .sort((a, b) => b.span.durationMs - a.span.durationMs);
  return {
    root: safeName(rootSpan?.name) ?? 'other',
    ...(route === null ? {} : { route }),
    durationMs: Math.round(endedAtMs - startedAtMs),
    dbQueryCount: queries.length,
    slowStatementsCapped: slow.length > slowStatementLimit,
    slowStatements: slow
      .slice(0, slowStatementLimit)
      .map(({ span, index }) =>
        summarizeSlowStatement({ span, index, queries, byId, startedAtMs })
      ),
    ...summarizeTraceSpans(traceSpans),
  };
}
