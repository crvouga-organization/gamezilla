import { deferredModule } from '@platform/async-shared/deferred';
import { withFrameworkQueries } from '@platform/sync-engine-results-shared/with-framework-queries';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import { withFrameworkMutations } from '@platform/sync-engine-shared/with-framework-mutations';
import {
  type ServerDemand,
  serverAlwaysNeeded,
} from '@platform/sync-engine-snapshots-client/server-demand';
import type { CreateLocalSyncEngineOptions } from './sync-engine-port';

export const QUEUED_MUTATION = deferredModule(
  () => import('./apply-queued-mutation')
);
export const LOCAL_WRITE_CAPTURE = deferredModule(
  () => import('@platform/sync-engine-shared/write-capture')
);
export const AST_MUTATION_SQL = deferredModule(
  () => import('@platform/sync-engine-shared/wrap-mutation-db')
);

export function loadMutationModules() {
  return [
    LOCAL_WRITE_CAPTURE.load(),
    AST_MUTATION_SQL.load(),
    QUEUED_MUTATION.load(),
  ] as const;
}

export type MutationRegistrySource =
  | MutationRegistry
  | (() => Promise<MutationRegistry>);

const resolvedMutationRegistries = new WeakMap<
  () => Promise<MutationRegistry>,
  MutationRegistry
>();

export function peekMutationRegistry(
  source: MutationRegistrySource
): MutationRegistry | undefined {
  return typeof source === 'function'
    ? resolvedMutationRegistries.get(source)
    : source;
}

export async function resolveMutationRegistry(
  source: MutationRegistrySource
): Promise<MutationRegistry> {
  if (typeof source !== 'function') return source;
  const cached = resolvedMutationRegistries.get(source);
  if (cached !== undefined) return cached;
  const resolved = await source();
  resolvedMutationRegistries.set(source, resolved);
  return resolved;
}

export type ResolvedLocalSyncEngineOptions = Omit<
  CreateLocalSyncEngineOptions,
  'mutationRegistry' | 'loadMutationRegistry' | 'serverDemand'
> & {
  readonly mutationRegistry: MutationRegistrySource;
  readonly serverDemand: ServerDemand;
};

export function withFrameworkOptions(
  options: CreateLocalSyncEngineOptions
): ResolvedLocalSyncEngineOptions {
  const queryRegistry = withFrameworkQueries(
    options.queryRegistry ?? options.push?.queryRegistry ?? {}
  );
  let cached: Promise<MutationRegistry> | null = null;
  const loadMutationRegistry = options.loadMutationRegistry;
  const mutationRegistry: MutationRegistrySource =
    options.mutationRegistry !== undefined
      ? withFrameworkMutations(options.mutationRegistry)
      : () => {
          cached ??= (
            loadMutationRegistry?.() ?? Promise.resolve<MutationRegistry>({})
          ).then(withFrameworkMutations);
          return cached;
        };
  return {
    ...options,
    mutationRegistry,
    queryRegistry,
    serverDemand: options.serverDemand ?? serverAlwaysNeeded(),
    ...(options.push === undefined
      ? {}
      : { push: { ...options.push, queryRegistry } }),
  };
}
