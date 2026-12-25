import type { Sql } from '@platform/sql-shared/sql';
import {
  resultScopeQualifier,
  scopeHash,
} from '@platform/sync-engine-shared/canonical';
import type { ObservableQuery } from '@platform/sync-engine-shared/queries-types';
import type { ResultPeriod } from '@platform/sync-engine-shared/result-query';
import { DEFAULT_RESULT_STALE_AFTER_MS } from '@platform/sync-engine-shared/result-query';

export type QueryDescription = {
  readonly name: string;
  readonly storage: 'entities' | 'result';
  readonly version: number | null;
  readonly staleAfterMs: number;
  readonly periodAt: (nowMs: number) => ResultPeriod | null;
  readonly read: ((params: unknown) => Sql<Record<string, unknown>>) | null;
};

export function describeQuery(def: ObservableQuery): QueryDescription {
  if (def.storage === 'result') {
    const period = def.period;
    return {
      name: def.name,
      storage: 'result',
      version: def.version,
      staleAfterMs: def.staleAfterMs,
      periodAt: (nowMs) => period?.(nowMs) ?? null,
      read: null,
    };
  }
  const optionalRead: {
    readonly read?: (params: unknown) => Sql<Record<string, unknown>>;
  } = def;
  return {
    name: def.name,
    storage: 'entities',
    version: null,
    staleAfterMs: DEFAULT_RESULT_STALE_AFTER_MS,
    periodAt: () => null,
    read: optionalRead.read ?? null,
  };
}

export function scopeOfDescription(args: {
  readonly description: QueryDescription;
  readonly params: unknown;
  readonly period: ResultPeriod | null;
  readonly actorId: string;
}): string {
  const { description } = args;
  return description.version === null
    ? scopeHash(description.name, args.params)
    : scopeHash(
        description.name,
        args.params,
        resultScopeQualifier({
          version: description.version,
          period: args.period?.key ?? null,
          actorId: args.actorId,
        })
      );
}
