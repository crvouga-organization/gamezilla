import { ATTR } from '@pkgs/observability-root-shared-ts/attributes';
import type { NarrateSpan } from '@pkgs/observability-root-shared-ts/narrate';
import {
  allOf,
  attributeMatches,
  named,
  slowerThan,
} from '@pkgs/observability-root-shared-ts/span-filter';
import { safeName, secondsBefore } from './production-diagnostics';

const sampleLimit = 5;
const spanLimit = 250;
const route = /^\/api\/[a-z0-9_:/-]{0,60}$/i;
const firstTable = /\b(?:from|into|update|join)\s+([a-z_][a-z0-9_]{0,62})\b/i;

const slowLoads = {
  device: allOf(named('sync.work.read'), slowerThan(1000)),
  server: allOf(attributeMatches(ATTR.HTTP_ROUTE, /query$/), slowerThan(750)),
  session: allOf(
    attributeMatches(ATTR.HTTP_ROUTE, /^\/api\/(auth|identity|pubsub)/),
    slowerThan(250)
  ),
} as const;

export const slowTraceSources = ['device', 'server', 'session'] as const;

export function loadHangQueries(end: number) {
  return slowTraceSources.flatMap((source) =>
    [3600, 86_400].map((seconds) => ({
      source,
      seconds,
      window: secondsBefore(end, seconds),
      filter: slowLoads[source],
    }))
  );
}

export function slowestTraceIds(
  hits: readonly {
    readonly id: string;
    readonly durationMs: number | null;
  }[]
): string[] {
  const slowest = [...hits].sort(
    (a, b) => (b.durationMs ?? 0) - (a.durationMs ?? 0)
  );
  return [...new Set(slowest.map((hit) => hit.id))].slice(0, sampleLimit);
}

function tableOf(statement: unknown): string | null {
  return typeof statement === 'string'
    ? safeName(firstTable.exec(statement)?.[1])
    : null;
}

export function summarizeTraceSpans(traceSpans: readonly NarrateSpan[]) {
  const spans = [...traceSpans].sort((a, b) => a.startTimeMs - b.startTimeMs);
  const startedAtMs = spans[0]?.startTimeMs ?? 0;
  return {
    capped: spans.length > spanLimit,
    spans: spans.slice(0, spanLimit).map((span) => {
      const path = span.attributes[ATTR.HTTP_ROUTE];
      const table = tableOf(span.attributes[ATTR.DB_QUERY_TEXT]);
      return {
        name: safeName(span.name) ?? 'other',
        offsetMs: Math.round(span.startTimeMs - startedAtMs),
        durationMs: Math.round(span.durationMs),
        ...(span.status === 'error' ? { failed: true } : {}),
        ...(typeof path === 'string' && route.test(path)
          ? { route: path }
          : {}),
        ...(table === null ? {} : { table }),
      };
    }),
  };
}
