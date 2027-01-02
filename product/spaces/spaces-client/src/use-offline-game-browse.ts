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
import {
  GAME_HOME_SCREEN,
  type SelectedGameId,
  SelectGame,
  ShowGameScreen,
} from '@product/spaces-shared/games';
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
  | { readonly kind: 'home' }
  | { readonly kind: 'mode'; readonly screen: string; readonly game: string };

function readBrowse(value: string | null): LocalBrowse {
  if (value === null) return { kind: 'room' };
  if (value === '') return { kind: 'home' };
  const split = value.indexOf(':');
  if (split <= 0 || split >= value.length - 1) return { kind: 'home' };
  return {
    kind: 'mode',
    screen: value.slice(0, split),
    game: value.slice(split + 1),
  };
}

function serializeBrowse(choice: LocalBrowse): string | null {
  if (choice.kind === 'room') return null;
  if (choice.kind === 'home') return '';
  return `${choice.screen}:${choice.game}`;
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
  let unsaved: { readonly key: string; readonly choice: LocalBrowse } | null =
    null;
  createSteadyEffect(key, (current) => {
    const refresh = () => {
      setReady(store.isHydrated(current));
      setLocal(
        unsaved?.key === current
          ? unsaved.choice
          : readBrowse(store.getValue(current))
      );
    };
    const unsubscribe = store.subscribe(current, refresh);
    refresh();
    void store.hydrate(current).catch((error: unknown) => {
      log.error('Offline mode choice could not be read', { error });
      if (key() === current) setReady(true);
    });
    return unsubscribe;
  });
  const choose = (choice: LocalBrowse): void => {
    const pending = { key: untrack(key), choice };
    unsaved = pending;
    setLocal(choice);
    void store.write(pending.key, serializeBrowse(choice)).then(
      () => {
        if (unsaved === pending) unsaved = null;
      },
      (error: unknown) => {
        log.error('Offline mode choice could not be saved', { error });
      }
    );
  };
  return { local, ready, choose };
}

function matchesRoom(
  choice: LocalBrowse,
  roomScreen: string,
  roomGame: SelectedGameId
): boolean {
  if (choice.kind === 'home') return roomScreen === GAME_HOME_SCREEN;
  if (choice.kind === 'mode')
    return roomScreen === choice.screen && roomGame === choice.game;
  return true;
}

function usePromoteStoredBrowse(
  stored: StoredBrowse,
  selectedScreen: () => string,
  selectedGame: () => SelectedGameId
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
      screen: selectedScreen(),
      game: selectedGame(),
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
      if (matchesRoom(now.choice, now.screen, now.game)) {
        stored.choose({ kind: 'room' });
        return;
      }
      if (promotion.active) return;
      promotion.active = true;
      if (now.choice.kind === 'home') {
        dispatch(ShowGameScreen({ screen: GAME_HOME_SCREEN }));
      } else {
        dispatch(
          SelectGame({ game: now.choice.game, screen: now.choice.screen })
        );
      }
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

function useBrowseCommit(stored: StoredBrowse) {
  const engine = useSyncEngine();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const spaceId = useSpaceRoomSessionId();
  const session = useSpaceSessionStatus();
  const synced = useSpaceRoomStatusField('isSynced');
  const commit = (draft: LocalBrowse, send: () => void): void => {
    untrack(() => {
      if (session?.readOnly) return;
      const online = browseOnline(engine, localSoloSpaces, spaceId());
      if (online && synced()) {
        if (!stored.ready() || stored.local().kind !== 'room')
          stored.choose({ kind: 'room' });
      } else {
        stored.choose(draft);
        if (online) return;
      }
      send();
    });
  };
  return { session, commit };
}

export function useOfflineGameBrowse(
  selectedScreen: () => string,
  selectedGame: () => SelectedGameId,
  stored: StoredBrowse
) {
  const dispatch = useSpaceRoomDispatch();
  const { session, commit } = useBrowseCommit(stored);
  usePromoteStoredBrowse(stored, selectedScreen, selectedGame);

  return {
    shownScreen: (): string => {
      if (session?.following) return selectedScreen();
      const choice = stored.local();
      if (choice.kind === 'home') return GAME_HOME_SCREEN;
      if (choice.kind === 'mode') return choice.screen;
      return selectedScreen();
    },
    shownGame: (): SelectedGameId => {
      if (session?.following) return selectedGame();
      const choice = stored.local();
      return choice.kind === 'mode' ? choice.game : selectedGame();
    },
    chooseMode: (screen: string, game: string) =>
      commit({ kind: 'mode', screen, game }, () =>
        dispatch(SelectGame({ game, screen }))
      ),
    showScreen: (screen: string) => {
      if (screen === GAME_HOME_SCREEN) {
        commit({ kind: 'home' }, () =>
          dispatch(ShowGameScreen({ screen: GAME_HOME_SCREEN }))
        );
        return;
      }
      const current = untrack(stored.local);
      const game =
        current.kind === 'mode' ? current.game : untrack(selectedGame);
      const draft: LocalBrowse =
        game === null ? { kind: 'home' } : { kind: 'mode', screen, game };
      commit(draft, () => dispatch(ShowGameScreen({ screen })));
    },
    showHome: () =>
      commit({ kind: 'home' }, () =>
        dispatch(ShowGameScreen({ screen: GAME_HOME_SCREEN }))
      ),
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
