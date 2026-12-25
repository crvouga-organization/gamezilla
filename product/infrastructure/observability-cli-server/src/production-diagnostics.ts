import {
  allOf,
  failed,
  named,
  type SpanFilter,
  slowerThan,
} from '@pkgs/observability-root-shared-ts/span-filter';
import type {
  TimeRange,
  TraceRef,
} from '@pkgs/observability-root-shared-ts/types';

const traceLimit = 20;
const libraryList = /^[a-z0-9_, "$/-]{0,300}$/i;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function safeName(value: unknown): string | null {
  return typeof value === 'string' && /^[a-z][a-z0-9_.-]{0,79}$/i.test(value)
    ? value
    : null;
}

export function safeLibraryList(value: unknown): string | null {
  return typeof value === 'string' && libraryList.test(value) ? value : null;
}

export function planetScaleTarget(identityJson: string): string {
  const identity = record(JSON.parse(identityJson));
  const organization = safeName(
    record(identity['external'])['planetscaleOrganization']
  );
  const namespace = safeName(record(identity['technical'])['namespace']);
  if (organization === null || namespace === null) {
    throw new Error('Invalid PlanetScale identity');
  }
  return `https://api.planetscale.com/v1/organizations/${organization}/databases/${namespace}-production/branches/main`;
}

export function summarizeParameters(response: readonly unknown[]) {
  return response
    .map(record)
    .flatMap((parameter) => {
      const name = safeName(parameter['name']);
      if (name === null) return [];
      const preload =
        name === 'shared_preload_libraries' ||
        name === 'session_preload_libraries';
      const pgStat = name.startsWith('pg_stat_statements.');
      const overridden =
        parameter['value'] !== null &&
        parameter['value'] !== undefined &&
        parameter['value'] !== parameter['default_value'];
      if (!preload && !pgStat && !overridden) return [];
      return [
        {
          name,
          namespace: safeName(parameter['namespace']),
          overridden,
          restart: parameter['restart'] === true,
          internal: parameter['internal'] === true,
          requiresUpdate: typeof parameter['requires_update'] === 'string',
          ...(preload
            ? {
                value: safeLibraryList(parameter['value']),
                defaultValue: safeLibraryList(parameter['default_value']),
              }
            : {}),
        },
      ];
    })
    .slice(0, 100);
}

export function summarizeExtensions(response: readonly unknown[]) {
  return response
    .map(record)
    .flatMap((extension) => {
      const name = safeName(extension['name']);
      if (
        name === null ||
        (extension['enabled'] !== true && name !== 'pg_stat_statements')
      )
        return [];
      return [
        {
          name,
          enabled:
            typeof extension['enabled'] === 'boolean'
              ? extension['enabled']
              : null,
          canEnable: extension['can_enable'] === true,
          internal: extension['internal'] === true,
          requiresImage:
            record(extension['requirements'])['postgres_image_version'] != null,
        },
      ];
    })
    .slice(0, 100);
}

export function diagnosticsEnd(input: string, now: number): number {
  if (input === '') return Math.floor(now / 1000);
  const ms = Date.parse(input);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(input) ||
    !Number.isFinite(ms) ||
    new Date(ms).toISOString() !== input.replace('Z', '.000Z') ||
    ms > now ||
    ms < now - 7 * 24 * 60 * 60 * 1000
  ) {
    throw new Error(
      'Diagnostics window end must be UTC within the past seven days'
    );
  }
  return ms / 1000;
}

export type TraceQuery = {
  readonly window: TimeRange;
  readonly filter: SpanFilter;
};

export function secondsBefore(end: number, seconds: number): TimeRange {
  return { startMs: (end - seconds) * 1000, endMs: end * 1000 };
}

const saveHangConditions = {
  'slower than 1 s': slowerThan(1000),
  failed,
} as const;

export function saveHangQueries(end: number) {
  return [300, 3600].flatMap((seconds) =>
    Object.entries(saveHangConditions).map(([condition, filter]) => ({
      seconds,
      condition,
      window: secondsBefore(end, seconds),
      filter: allOf(named('sync.batch.flush'), filter),
    }))
  );
}

function nanosOf(ms: number): string {
  return `${String(Math.round(ms))}000000`;
}

export function summarizeTraceHits(refs: readonly TraceRef[], cut: boolean) {
  const valid = refs.filter((ref) => /^[a-f0-9]{32}$/i.test(ref.traceId));
  return {
    capped: cut || valid.length > traceLimit,
    traces: valid.slice(0, traceLimit).map((ref) => ({
      id: ref.traceId,
      startTimeUnixNano: nanosOf(ref.startedAtMs),
      durationMs: Math.round(ref.durationMs),
    })),
  };
}

export function summarizeIndexMetadata(name: string, comment: string | null) {
  if (comment === null || !name.startsWith('autoidx_')) return null;
  try {
    const meta = record(JSON.parse(comment));
    if (meta['name'] !== name) return null;
    const deprecatedAt = meta['deprecatedAt'];
    const usageAtDeprecation = meta['usageAtDeprecation'];
    return {
      deprecatedAt:
        typeof deprecatedAt === 'number' && Number.isSafeInteger(deprecatedAt)
          ? deprecatedAt
          : null,
      usageAtDeprecation:
        typeof usageAtDeprecation === 'number' &&
        Number.isSafeInteger(usageAtDeprecation)
          ? usageAtDeprecation
          : null,
    };
  } catch {
    return null;
  }
}
