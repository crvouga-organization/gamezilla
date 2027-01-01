import { createSteadyEffect } from '@platform/clock-client/steady';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  useSyncEngine,
  useSyncEngineInstance,
} from '@platform/sync-engine-client/sync-engine-context';
import { useCreateId } from '@platform/uuid-client/solid';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  CATALOGUE_LOAD_QUERY,
  type CatalogueLoadRow,
  type CatalogueSourceOffer,
  catalogueLoadId,
} from '@product/puzzle-import-shared/catalogue-load';
import { startCatalogueLoad } from '@product/puzzle-import-shared/catalogue-load-mutations';
import { createMemo, createSignal } from 'solid-js';
import { useCatalogueLoadStop } from './use-catalogue-load-stop';
import { useCatalogueSourceUpload } from './use-catalogue-source-upload';
import { useSavedCatalogueSource } from './use-saved-catalogue-source';

export function useCatalogueLoadJob(offer: CatalogueSourceOffer) {
  const decision = useDecision(PERMISSION.puzzlesManage);
  const connection = useSyncEngine();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const allowed = () => decision().allowed && connection.status().online;
  const source = useSavedCatalogueSource(offer.source);
  const sourceUpload = useCatalogueSourceUpload(offer.source);
  createSteadyEffect(source.source, (saved) => {
    if (saved !== null) sourceUpload.setFile(null);
  });
  const id = catalogueLoadId(offer.namespace);
  const query = createQuery(
    () =>
      sql<CatalogueLoadRow>`SELECT * FROM chess_puzzle_load WHERE id = ${id} AND deleted_at IS NULL`
  );
  const ready = useLoadSubscription(offer.namespace, allowed);
  const start = async (): Promise<void> => {
    const saved = source.source();
    if (saved === null)
      throw new Error(`Save a ${offer.source.name} before adding puzzles.`);
    const result = await mutations.mutate(startCatalogueLoad, {
      namespace: offer.namespace,
      source: offer.source.key,
      uploadId: createId(),
      sourceId: saved.id,
      filename: saved.filename,
      chunks: saved.chunks,
    });
    if (!result.ok)
      throw new Error(
        result.failures.map((failure) => failure.message).join(' ')
      );
  };
  const stopping = useCatalogueLoadStop(
    () => query.rows()[0],
    sourceUpload.abortUpload
  );
  return {
    decision,
    connection,
    ready,
    loading: () => decision().allowed && query.isLoading(),
    ...sourceUpload,
    job: stopping.job,
    source,
    start,
    stop: stopping.stop,
  };
}

function useLoadSubscription(namespace: string, allowed: () => boolean) {
  const sync = useSyncEngineInstance();
  const [ready, setReady] = createSignal(false);
  const enabled = createMemo(allowed);
  useLiveSocket('puzzle-import', enabled);
  createSteadyEffect(enabled, (on) => {
    setReady(false);
    if (!on) return;
    const held = sync.subscribeQueries([
      { name: CATALOGUE_LOAD_QUERY, params: { namespace } },
    ]);
    let alive = true;
    void held.ready.then((ok) => {
      if (alive) setReady(ok);
    });
    return () => {
      alive = false;
      held.unsubscribe();
    };
  });
  return ready;
}
