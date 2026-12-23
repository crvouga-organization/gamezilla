import { ATTR } from './attributes';
import type { NarrateSpan } from './narrate';
import {
  adjacentOf,
  compareCodeUnit,
  shapeRefs,
  traceRefOf,
  traceRefsOf,
  tracesWithAttribute,
} from './span-index';
import type {
  AdjacentActivity,
  RecentOptions,
  SearchOptions,
  TimeRange,
  Trace,
  TraceIdentifierKind,
  TraceMatch,
  TraceRef,
  TraceSchema,
  TraceStore,
} from './types';

const KEYS = {
  session: ATTR.SESSION_ID,
  mutation: ATTR.APP_MUTATION_ID,
  test: ATTR.APP_TEST_ID,
  user: ATTR.USER_ID,
  device: ATTR.APP_DEVICE_ID,
} as const satisfies Record<Exclude<TraceIdentifierKind, 'trace'>, string>;

type Kind = Exclude<TraceIdentifierKind, 'trace'>;

const KIND_ORDER = [
  'session',
  'mutation',
  'test',
  'user',
  'device',
] as const satisfies readonly Kind[];

const RECENT_LIMIT = 50;

export const ADJACENT_REACH_MS = 6 * 60 * 60 * 1000;

export type SpanLoad = {
  readonly spans: readonly NarrateSpan[];
  readonly partial: boolean;
};

export type SpanLoader = (range: TimeRange | undefined) => Promise<SpanLoad>;

export type SpanFilter = (span: NarrateSpan) => boolean;

export function wholeLoad(spans: readonly NarrateSpan[]): SpanLoad {
  return { spans, partial: false };
}

export class IndexedTraceStore implements TraceStore {
  constructor(
    readonly source: string,
    private readonly load: SpanLoader
  ) {}

  async recent(
    window: TimeRange,
    options?: RecentOptions
  ): Promise<readonly TraceRef[]> {
    const shared = { ...options, limit: options?.limit ?? RECENT_LIMIT };
    const errors = await this.findWhere(window, isError, {
      ...shared,
      search: 'errors',
    });
    if (options?.errorsOnly === true) return errors;
    const newest = await this.findWhere(window, () => true, {
      ...shared,
      search: 'recent',
    });
    const merged = new Map(errors.map((ref) => [ref.traceId, ref]));
    for (const ref of newest) merged.set(ref.traceId, ref);
    return [...merged.values()].sort(errorsFirst);
  }

  async findWhere(
    window: TimeRange,
    filter: SpanFilter,
    options?: SearchOptions & { readonly search?: string }
  ): Promise<TraceRef[]> {
    const loaded = await this.load(window);
    const ids = new Set(
      loaded.spans
        .filter((span) => startsIn(span, window) && filter(span))
        .map((span) => span.traceId)
    );
    const refs = traceRefsOf(
      loaded.spans.filter((span) => ids.has(span.traceId))
    );
    return this.shaped(refs, loaded, {
      search: options?.search ?? 'matching spans',
      options,
    });
  }

  async adjacent(window: TimeRange): Promise<AdjacentActivity> {
    const loaded = await this.load({
      startMs: window.startMs - ADJACENT_REACH_MS,
      endMs: window.endMs + ADJACENT_REACH_MS,
    });
    return adjacentOf(traceRefsOf(loaded.spans), window);
  }

  private async by(
    kind: Kind,
    value: string,
    scope: { readonly window?: TimeRange; readonly options?: SearchOptions }
  ): Promise<TraceRef[]> {
    const loaded = await this.load(scope.window);
    const refs = tracesWithAttribute(loaded.spans, {
      key: KEYS[kind],
      value,
      ...(scope.window === undefined ? {} : { window: scope.window }),
    });
    return this.shaped(refs, loaded, {
      search: `${KEYS[kind]} = ${value}`,
      options: scope.options,
    });
  }

  private shaped(
    refs: readonly TraceRef[],
    loaded: SpanLoad,
    query: {
      readonly search: string;
      readonly options: SearchOptions | undefined;
    }
  ): TraceRef[] {
    const kept = shapeRefs(refs, query.search, query.options);
    if (loaded.partial)
      query.options?.onTruncated?.({
        search: query.search,
        kept: kept.length,
        reason: 'range',
      });
    return kept;
  }

  findByUser(
    userId: string,
    window: TimeRange,
    options?: SearchOptions
  ): Promise<readonly TraceRef[]> {
    return this.by('user', userId, scopeOf(window, options));
  }
  findBySession(
    sessionId: string,
    window: TimeRange,
    options?: SearchOptions
  ): Promise<readonly TraceRef[]> {
    return this.by('session', sessionId, scopeOf(window, options));
  }
  findByMutation(value: string): Promise<readonly TraceRef[]> {
    return this.by('mutation', value, {});
  }
  findByTest(value: string): Promise<readonly TraceRef[]> {
    return this.by('test', value, {});
  }
  findByDevice(
    deviceId: string,
    window: TimeRange,
    options?: SearchOptions
  ): Promise<readonly TraceRef[]> {
    return this.by('device', deviceId, scopeOf(window, options));
  }

  async find(value: string, window: TimeRange): Promise<TraceMatch | null> {
    const direct = await this.getTrace(value);
    if (direct !== null)
      return {
        kind: 'trace',
        value,
        traces: [traceRefOf(value, direct.spans)],
      };
    for (const kind of KIND_ORDER) {
      const found = await this.by(
        kind,
        value,
        kind === 'user' ? { window } : {}
      );
      if (found.length > 0) return { kind, value, traces: found };
    }
    return null;
  }

  getTrace(traceId: string): Promise<Trace | null> {
    return this.traceIn(traceId, undefined);
  }

  async traceIn(
    traceId: string,
    window: TimeRange | undefined
  ): Promise<Trace | null> {
    const spans = (await this.load(window)).spans.filter(
      (span) => span.traceId === traceId
    );
    return spans.length === 0 ? null : { traceId, spans };
  }

  async schema(): Promise<TraceSchema> {
    const { spans } = await this.load(undefined);
    return {
      attributeNames: [
        ...new Set(spans.flatMap((span) => Object.keys(span.attributes))),
      ].sort(compareCodeUnit),
      eventNames: [
        ...new Set(
          spans.flatMap((span) => span.events?.map((event) => event.name) ?? [])
        ),
      ].sort(compareCodeUnit),
      spanNames: [...new Set(spans.map((span) => span.name))].sort(
        compareCodeUnit
      ),
    };
  }
}

function isError(span: NarrateSpan): boolean {
  return span.status === 'error';
}

function errorsFirst(a: TraceRef, b: TraceRef): number {
  return (
    Number(b.errorCount > 0) - Number(a.errorCount > 0) ||
    b.startedAtMs - a.startedAtMs ||
    compareCodeUnit(a.traceId, b.traceId)
  );
}

function startsIn(span: NarrateSpan, window: TimeRange): boolean {
  return span.startTimeMs >= window.startMs && span.startTimeMs <= window.endMs;
}

function scopeOf(
  window: TimeRange,
  options: SearchOptions | undefined
): { readonly window: TimeRange; readonly options?: SearchOptions } {
  return options === undefined ? { window } : { window, options };
}
