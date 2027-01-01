import type { Topic } from '@platform/pubsub-shared/topic';
import type { Sql } from '@platform/sql-shared/sql';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Bookmark, QueryBookmark } from './bookmark';
import type { ResultQueryDef } from './result-query';
import type { QueryRow } from './v2';

export type QueryChannelsCtx = {
  readonly actorId: string;
  readonly pushTopic?: Topic;
};

export const DEFAULT_QUERY_LIMIT = 2000;

export type QueryCtx = {
  readonly db: {
    readonly query: (query: Sql<unknown>) => Promise<QueryRow[]>;
  };
  readonly env: {
    readonly actorId: string;
    readonly deviceId: string;
    readonly accountId: string | null;
    readonly isAnon: boolean;
    readonly now: () => Date;
    readonly authenticatedAtMs?: number;
  };
  readonly bookmark?: Bookmark;
};

type QueryAuthorize<P> = {
  bivarianceHack(ctx: QueryCtx, params: P): Promise<boolean>;
}['bivarianceHack'];

export type QueryTables = Readonly<Record<string, readonly QueryRow[]>>;

type QueryRun<P> = {
  bivarianceHack(ctx: QueryCtx, params: P): Promise<QueryTables>;
}['bivarianceHack'];

type QueryRunMany<P> = {
  bivarianceHack(
    ctx: QueryCtx,
    params: readonly P[]
  ): Promise<readonly QueryTables[]>;
}['bivarianceHack'];

type QueryPrefetch<P> = {
  bivarianceHack(
    db: QueryCtx['db'],
    params: readonly P[]
  ): Promise<void> | void;
}['bivarianceHack'];

type QueryEntryChannel<P> = {
  bivarianceHack(params: P, ctx: QueryChannelsCtx): Topic[];
}['bivarianceHack'];

type QuerySharedCacheTopic<P> = {
  bivarianceHack(params: P): Topic | undefined;
}['bivarianceHack'];

type QueryRead<P, Row extends Record<string, unknown>> = {
  bivarianceHack(params: P): Sql<Row>;
}['bivarianceHack'];

export type QueryHeldCtx = Pick<QueryCtx, 'db'> & {
  readonly env: Pick<QueryCtx['env'], 'actorId'>;
};

type QueryHeldByNewOwner<P> = {
  bivarianceHack(ctx: QueryHeldCtx, params: P): Promise<boolean>;
}['bivarianceHack'];

export type QueryDef<
  P = unknown,
  Row extends Record<string, unknown> = Record<string, unknown>,
> = {
  readonly storage: 'entities';
  readonly authority: 'server';
  readonly name: string;
  readonly run: QueryRun<P>;
  readonly runMany?: QueryRunMany<P>;
  readonly prefetch?: QueryPrefetch<P>;
  readonly limit?: number;
  readonly limitIsDefault?: boolean;
  readonly params?: StandardSchemaV1<unknown, P>;
  readonly sampleParams?: P;
  readonly authorize?: QueryAuthorize<P>;
  readonly allowAnon?: boolean;
  readonly entryChannel?: QueryEntryChannel<P> | false;
  readonly changesWith?: 'owner' | 'followed';
  // Only name a proven owner. Unknown ids still need an echo or a reread.
  readonly optimisticRowOwner?: (
    table: string,
    id: string
  ) => string | undefined;
  readonly changesAlsoWith?: readonly Topic[];
  readonly trustedForMs?: number;
  readonly noticesLater?: readonly string[];
  readonly bringsOthers?: Readonly<
    Record<string, (row: QueryRow, ctx: QueryChannelsCtx) => boolean>
  >;
  readonly heldByNewOwner?: true | QueryHeldByNewOwner<P>;
  readonly bookmark?: QueryBookmark;
  readonly sharedCacheTopic?: Topic;
  readonly sharedCacheTopicFor?: QuerySharedCacheTopic<P>;
  readonly hydrates: readonly string[];
  readonly read?: QueryRead<P, Row>;
};

export type QueryDefInput<
  P = unknown,
  Row extends Record<string, unknown> = Record<string, unknown>,
> = Omit<
  QueryDef<P, Row>,
  | 'limitIsDefault'
  | 'storage'
  | 'authority'
  | 'sharedCacheTopic'
  | 'sharedCacheTopicFor'
  | 'hydrates'
> & {
  readonly sharedCacheTopic?: never;
  readonly sharedCacheTopicFor?: never;
  readonly hydrates?: readonly string[];
};

export type ReadableQueryDef<
  P = unknown,
  Row extends Record<string, unknown> = Record<string, unknown>,
> = QueryDef<P, Row> & { readonly read: QueryRead<P, Row> };

export type QueryContract =
  | QueryDef<unknown>
  | ResultQueryDef<string, unknown, unknown>;

export type QueryRegistry = Readonly<Record<string, QueryContract>>;

export function isResultQuery(
  def: QueryContract
): def is ResultQueryDef<string, unknown, unknown> {
  return def.storage === 'result';
}

export type ObservableQuery =
  | ReadableQueryDef<unknown, Record<string, unknown>>
  | ResultQueryDef<string, unknown, unknown>;

export type QueryParams<D> =
  D extends ResultQueryDef<string, infer P, unknown>
    ? P
    : D extends ReadableQueryDef<infer P, Record<string, unknown>>
      ? P
      : never;

export type QueryValue<D> =
  D extends ResultQueryDef<string, unknown, infer R>
    ? R
    : D extends ReadableQueryDef<unknown, infer Row>
      ? readonly Row[]
      : never;
