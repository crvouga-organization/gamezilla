import type {
  ComposeCtx,
  ComposedRunner,
  SnapshotRunner,
} from '@platform/sync-engine-results-shared/result-runner';
import type { QueryCtx } from '@platform/sync-engine-shared/queries-types';
import type {
  ComputedResult,
  ResultQueryDef,
} from '@platform/sync-engine-shared/result-query';

type QueryAuthorization<P> = {
  readonly allowAnon?: boolean;
  readonly authorize?: (ctx: QueryCtx, params: P) => Promise<boolean>;
};

export type SnapshotImplementation<P, R> = QueryAuthorization<P> & {
  readonly run: (ctx: QueryCtx, params: P) => Promise<R | ComputedResult<R>>;
  readonly compose?: never;
  readonly singleStatement?: boolean;
};

export type ComposedImplementation<P, R> = QueryAuthorization<P> & {
  readonly compose: (
    ctx: ComposeCtx,
    params: P
  ) => Promise<R | ComputedResult<R>>;
  readonly run?: never;
};

export function implementQuery<N extends string, P, R>(
  contract: ResultQueryDef<N, P, R>,
  implementation: ComposedImplementation<P, R>
): ComposedRunner<P, R>;
export function implementQuery<N extends string, P, R>(
  contract: ResultQueryDef<N, P, R>,
  implementation: SnapshotImplementation<P, R>
): SnapshotRunner<P, R>;
export function implementQuery<N extends string, P, R>(
  contract: ResultQueryDef<N, P, R>,
  implementation: SnapshotImplementation<P, R> | ComposedImplementation<P, R>
): SnapshotRunner<P, R> | ComposedRunner<P, R> {
  return { contract, ...implementation };
}
