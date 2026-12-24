import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type {
  ObservableQuery,
  QueryParams,
  QueryValue,
} from '@platform/sync-engine-shared/queries-types';
import { type Accessor, createMemo } from 'solid-js';
import { populationReadOf } from './population-read';

export function usePopulationRead<D extends ObservableQuery>(
  definition: D,
  params: Accessor<QueryParams<D>>
) {
  const engine = useSyncEngine();
  const state = createQuery(definition, params);
  const read = createMemo(() => populationReadOf(state()));
  return {
    shown: (): QueryValue<D> | undefined => read().value,
    loading: () => read().loading,
    failed: () => read().failed,
    reread: () => engine.refreshQueries(),
  };
}
