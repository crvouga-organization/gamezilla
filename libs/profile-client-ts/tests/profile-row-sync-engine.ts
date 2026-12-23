import type {
  SyncEngine,
  WatchSubscription,
} from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { fakeSyncEngine } from './fake-sync-engine';

type Row = Readonly<Record<string, unknown>>;

const PROFILE_ROW_KEYS = [
  'id',
  'created_at',
  'username',
  'username_changed_at',
  'avatar_config',
  'account_kind',
] as const;

export type ProfileRowSource = {
  readonly getSnapshot: () => readonly Row[];
  readonly getHydrated: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly onWatch: () => void;
};

export function profileRowSyncEngine(source: ProfileRowSource): SyncEngine {
  const watch: SyncEngine['watch'] = <T extends Row>(
    _query: Parameters<SyncEngine['watch']>[0]
  ): WatchSubscription<readonly T[]> => {
    source.onWatch();
    return {
      getSnapshot: () => {
        const rows = source.getSnapshot();
        const typed = rows.filter((row): row is T =>
          PROFILE_ROW_KEYS.every((key) => key in row)
        );
        if (typed.length !== rows.length)
          throw new TypeError(
            'fake profile watch rows must carry profile columns'
          );
        return typed;
      },
      getHydrated: source.getHydrated,
      subscribe: source.subscribe,
    };
  };
  return fakeSyncEngine({ watch });
}
