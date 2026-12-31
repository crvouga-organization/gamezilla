import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  createOriginAvailabilitySnapshot,
  mayAnswer,
} from '@platform/http-context-client/solid';
import { useLogger } from '@platform/logger-client/solid';
import { useSecureStorageStore } from '@platform/secure-storage-client/solid';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { reachesServer } from '@platform/sync-engine-snapshots-client/sync-status';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useMyId } from '@product/auth-client/use-current-user';
import type { SelectedGameId } from '@product/spaces-shared/games';
import { SelectGame } from '@product/spaces-shared/games';
import { createMemo, createSignal, untrack } from 'solid-js';
import { useGameOutlines } from './game-registry-source';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';
import { useSpaceRoomSessionId } from './space-room-context';
import {
  useSpaceRoomDispatch,
  useSpaceRoomStatusField,
} from './use-space-room-selector';

type LocalBrowse =
  | { readonly kind: 'room' }
  | { readonly kind: 'list' }
  | { readonly kind: 'game'; readonly game: string };

function readBrowse(value: string | null): LocalBrowse {
  if (value === null) return { kind: 'room' };
  if (value === '') return { kind: 'list' };
  return { kind: 'game', game: value };
}

export type StoredBrowse = {
  readonly local: () => LocalBrowse;
  readonly ready: () => boolean;
  readonly choose: (choice: LocalBrowse) => void;
};

export function useStoredBrowse(): StoredBrowse {
  const store = useSecureStorageStore();
  const myId = useMyId();
  const spaceId = useSpaceRoomSessionId();
  const log = useLogger('offline-game-browse');
  const key = createMemo(
    () => `space.game-browse.${myId()}.${spaceId() ?? ''}`
  );
  const [local, setLocal] = createSignal<LocalBrowse>({ kind: 'room' });
  const [ready, setReady] = createSignal(false);
  createSteadyEffect(key, (current) => {
    const refresh = () => {
      setReady(store.isHydrated(current));
      setLocal(readBrowse(store.getValue(current)));
    };
    const unsubscribe = store.subscribe(current, refresh);
    refresh();
    void store.hydrate(current).catch((error: unknown) => {
      log.error('Offline game choice could not be read', { error });
      if (key() === current) setReady(true);
    });
    return unsubscribe;
  });
  const choose = (choice: LocalBrowse): void => {
    setLocal(choice);
    const value =
      choice.kind === 'game' ? choice.game : choice.kind === 'list' ? '' : null;
    void store.write(untrack(key), value).catch((error: unknown) => {
      log.error('Offline game choice could not be saved', { error });
    });
  };
  return { local, ready, choose };
}

function usePromoteStoredBrowse(
  stored: StoredBrowse,
  selectedGame: () => SelectedGameId | null
): void {
  const dispatch = useSpaceRoomDispatch();
  const engine = useSyncEngine();
  const session = useSpaceSessionStatus();
  const synced = useSpaceRoomStatusField('isSynced');
  const promotion = { active: false };
  createSteadyEffect(
    () => ({
      choice: stored.local(),
      online:
        reachesServer(engine.status()) &&
        !session?.readOnly &&
        !session?.checking,
      selected: selectedGame(),
      ready: stored.ready(),
      following: session?.following ?? false,
      synced: synced(),
    }),
    (now) => {
      if (now.following) {
        if (now.choice.kind !== 'room') stored.choose({ kind: 'room' });
        promotion.active = false;
        return;
      }
      if (
        !now.ready ||
        !now.online ||
        !now.synced ||
        now.choice.kind === 'room'
      ) {
        promotion.active = false;
        return;
      }
      const game = now.choice.kind === 'list' ? null : now.choice.game;
      if (now.selected === game) {
        stored.choose({ kind: 'room' });
        return;
      }
      if (promotion.active) return;
      promotion.active = true;
      dispatch(SelectGame({ game }));
    }
  );
}

function browseOnline(
  engine: ReturnType<typeof useSyncEngine>,
  localSoloSpaces: ReturnType<typeof useOptionalLocalSoloSpaces>,
  spaceId: string | null
): boolean {
  return (
    reachesServer(engine.status()) &&
    !(localSoloSpaces?.isLocal(spaceId ?? '') ?? false)
  );
}

export function useOfflineGameBrowse(
  selectedGame: () => SelectedGameId | null,
  stored: StoredBrowse
) {
  const dispatch = useSpaceRoomDispatch();
  const engine = useSyncEngine();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const spaceId = useSpaceRoomSessionId();
  const { local, choose } = stored;
  const session = useSpaceSessionStatus();
  const synced = useSpaceRoomStatusField('isSynced');
  const chooseGame = (game: SelectedGameId): void => {
    if (session?.readOnly) return;
    const online = browseOnline(engine, localSoloSpaces, spaceId());
    if (online && synced()) {
      if (!stored.ready() || local().kind !== 'room') choose({ kind: 'room' });
    } else {
      choose(game === null ? { kind: 'list' } : { kind: 'game', game });
      if (online) return;
    }
    dispatch(SelectGame({ game }));
  };
  usePromoteStoredBrowse(stored, selectedGame);
  return {
    shownGame: () => {
      if (session?.following) return selectedGame();
      const choice = local();
      if (choice.kind === 'list') return null;
      if (choice.kind === 'game') return choice.game;
      return selectedGame();
    },
    chooseGame,
    showList: () => chooseGame(null),
  };
}

export function useGameDownloads(opening: () => boolean): {
  readonly offline: () => boolean;
  readonly canDownload: () => boolean;
} {
  const engine = useSyncEngine();
  const origin = createOriginAvailabilitySnapshot();
  const outlines = useGameOutlines();
  const offline = (): boolean =>
    !engine.status().online || !mayAnswer(origin());
  const canDownload = (): boolean => !offline();
  createSteadyEffect(
    () => canDownload() && opening(),
    (wanted) => {
      if (!wanted) return;
      for (const outline of outlines)
        void outline.preloadMenu?.().catch(() => undefined);
    }
  );
  return { offline, canDownload };
}
