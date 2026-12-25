import { createContext } from 'solid-js';

export type SyncLocalDataActions = {
  clearLocalDatabaseAndReload: () => Promise<void>;
};

export const SyncLocalDataActionsContext =
  createContext<SyncLocalDataActions | null>(null);
