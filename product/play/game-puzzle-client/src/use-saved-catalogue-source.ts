import { createSteadyEffect } from '@platform/clock-client/steady';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { PuzzleCatalogueSource } from '@platform/turn-game-shared/game-puzzle-feed';
import { catalogueSource } from '@product/puzzle-import-shared/catalogue-source-contracts';
import { createMemo, untrack } from 'solid-js';

type SavedFile = Pick<PuzzleCatalogueSource, 'key' | 'name'>;

function savedCatalogueQuery(file: SavedFile) {
  return createQuery(catalogueSource, () => ({ key: file.key }));
}

type SavedState = ReturnType<ReturnType<typeof savedCatalogueQuery>>;

function isLoading(current: SavedState): boolean {
  switch (current.availability) {
    case 'reading':
      return true;
    case 'denied':
      return false;
    case 'available':
      return current.sync.kind === 'refreshing';
    case 'not_downloaded':
      return (
        current.sync.kind === 'refreshing' || current.sync.kind === 'synced'
      );
  }
}

function checkFailure(current: SavedState, name: string): Error | null {
  switch (current.availability) {
    case 'reading':
    case 'denied':
      return null;
    case 'available':
    case 'not_downloaded':
      return current.sync.kind === 'failed' || current.sync.kind === 'retrying'
        ? new Error(`The saved ${name} could not be checked.`)
        : null;
  }
}

export function useSavedCatalogueSource(file: SavedFile) {
  const connection = useSyncEngine();
  const state = savedCatalogueQuery(file);
  createSteadyEffect(
    () => {
      untrack(state);
    },
    () => {
      void connection.refreshQueries();
    }
  );
  const known = createMemo(() => {
    switch (state().availability) {
      case 'available':
        return true;
      default:
        return false;
    }
  });
  const source = createMemo(() => {
    const current = state();
    switch (current.availability) {
      case 'available':
        return current.value;
      default:
        return null;
    }
  });
  const loading = createMemo(() => isLoading(state()));
  const error = createMemo(() => checkFailure(state(), file.name));
  return {
    source,
    known,
    loading,
    error,
    reload: () => {
      void connection.refreshQueries();
    },
  };
}
