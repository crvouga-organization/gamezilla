import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import {
  GAME_HOME_SCREEN,
  GamesRoomAttr,
  SelectGame,
  ShowGameScreen,
} from '@libs/spaces-shared-ts/games';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';

import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { encodeSpaceActionKey } from './space-home-actions';
import { useSpaceOpenRooms } from './space-open-rooms-store';
import { useSpaceRoomSessionId } from './space-room-context';
import { useSpaceCan } from './use-space-can';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from './use-space-room-selector';

export function createPlayLock() {
  const boards = new Set<Accessor<boolean>>();
  return {
    hold(active: Accessor<boolean>) {
      boards.add(active);
      onCleanup(() => boards.delete(active));
    },
    held: () => untrack(() => Array.from(boards).some((active) => active())),
  };
}

export const PlayLockContext = createContext<ReturnType<
  typeof createPlayLock
> | null>(null);

export function useHoldGameScreen(active: Accessor<boolean>): void {
  useContext(PlayLockContext)?.hold(active);
}

export type GameScreen = {
  readonly screen: Accessor<string>;
  readonly show: (screen: string) => void;
  readonly showChoices: () => void;
};

function useSharedGameScreen(): GameScreen {
  const screen = useSpaceRoomSelector(GamesRoomAttr.screen.from);
  const dispatch = useSpaceRoomDispatch();
  const show = (next: string): void => {
    dispatch(ShowGameScreen({ screen: next }));
  };
  return {
    screen,
    show,
    showChoices: () => show(GAME_HOME_SCREEN),
  };
}

export type VisitedGameScreen = GameScreen & {
  readonly showInRoom: (screen: string) => void;
  readonly showHistory: (screen: 'history' | 'game-history') => void;
  readonly backFromBoard: (personal: boolean) => void;
  readonly showOwn: (screen: string) => void;
};
const ScreenContext = createContext<VisitedGameScreen | null>(null);

function useRecordShownScreen(
  screen: Accessor<string>,
  game: Accessor<string>,
  space: Accessor<string | null>
): void {
  const games = useGamesRegistry();
  const rooms = useSpaceOpenRooms();
  createEffect(
    () => {
      const shown = screen();
      const id = game();
      const recordable =
        shown !== GAME_HOME_SCREEN &&
        (games
          .find((entry) => entry.id === id)
          ?.actions?.some((action) => action.screen === shown) ??
          false);
      return [space(), id, shown, recordable] as const;
    },
    ([spaceId, gameId, shown, recordable]) => {
      if (spaceId !== null) rooms.history.visit(spaceId, gameId, shown);
      if (!recordable) return;
      const key = encodeSpaceActionKey(gameId, shown);
      if (rooms.recentActions.getSnapshot()[0] !== key) {
        rooms.recentActions.touch(key);
      }
    }
  );
}

function HostLeadsNotice(): JSX.Element {
  return (
    <Phrase purpose="annotation" testId={Handles.spaceHostLeads}>
      <Trans>The host leads this space. You follow along.</Trans>
    </Phrase>
  );
}

function useVisitedNavigation(args: {
  readonly game: Accessor<string>;
  readonly shared: GameScreen;
  readonly space: Accessor<string | null>;
  readonly lead: (screen: string) => void;
  readonly canShow: Accessor<boolean>;
}): VisitedGameScreen {
  const { shared, space, lead } = args;
  const lock = useContext(PlayLockContext);
  const session = useSpaceSessionStatus();
  const blocked = () =>
    (untrack(() => session?.readOnly) ?? false) || (lock?.held() ?? false);
  const [personal, setPersonal] = createSignal<string | null>(() => {
    shared.screen();
    space();
    args.game();
    return null;
  });
  createEffect(
    () => session?.readOnly ?? false,
    (following) => {
      if (following) setPersonal(null);
    }
  );
  const screen = createMemo(() =>
    session?.readOnly ? shared.screen() : (personal() ?? shared.screen())
  );
  useRecordShownScreen(screen, args.game, space);
  const show = (next: string): void => {
    if (blocked()) return;
    if (untrack(personal) === null) lead(next);
    else setPersonal(next === untrack(shared.screen) ? null : next);
  };
  return {
    screen,
    show,
    showOwn: (next: string) => {
      if (blocked()) return;
      if (untrack(args.canShow)) show(next);
      else setPersonal(next === untrack(shared.screen) ? null : next);
    },
    showChoices: () => show(GAME_HOME_SCREEN),
    showHistory: (next) => {
      if (blocked()) return;
      if (untrack(args.canShow)) show(next);
      else setPersonal(next);
    },
    showInRoom: (next: string) => {
      if (blocked()) return;
      setPersonal(null);
      lead(next);
    },
    backFromBoard: (onlyHere: boolean) => {
      if (blocked()) return;
      if (onlyHere || !untrack(args.canShow)) setPersonal(GAME_HOME_SCREEN);
      else show(GAME_HOME_SCREEN);
    },
  };
}

/** Spectators can leave a board locally without moving the room. */
export function GameScreenProvider(props: {
  readonly game: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const shared = useSharedGameScreen();
  const space = useSpaceRoomSessionId();
  const canShow = useSpaceCan(() => space() ?? '', PERMISSION.spacesShowScreen);
  const [hostLeads, setHostLeads] = createSignal<boolean>(() => {
    shared.screen();
    return false;
  });
  const navigation = useVisitedNavigation({
    game: () => props.game,
    shared,
    space,
    lead: (next) => {
      if (next === untrack(shared.screen)) return;
      if (untrack(canShow)) shared.show(next);
      else setHostLeads(true);
    },
    canShow,
  });
  return (
    <ScreenContext value={navigation}>
      <Show when={hostLeads()}>
        <HostLeadsNotice />
      </Show>
      {props.children}
    </ScreenContext>
  );
}

export function useGameScreen(): GameScreen {
  return useContext(ScreenContext) ?? useSharedGameScreen();
}

export function useVisitedGameScreen(): VisitedGameScreen {
  const navigation = useContext(ScreenContext);
  if (!navigation) throw new Error('GameScreenProvider missing');
  return navigation;
}

export function useSelectedSpaceGame() {
  return useSpaceRoomSelector(GamesRoomAttr.selected.from);
}

export function useOpenSpaceGameScreen(
  intent: 'select' | 'restore' = 'select'
): (game: string, screen: string) => void {
  const selected = useSelectedSpaceGame();
  const lock = useContext(PlayLockContext);
  const dispatch = useSpaceRoomDispatch();
  const navigation = useGameScreen();
  return (game, screen) => {
    if (lock?.held()) return;
    if (untrack(selected) === game) {
      navigation.show(screen);
      return;
    }
    if (intent === 'restore') return;
    dispatch(SelectGame({ game }));
    dispatch(ShowGameScreen({ screen }));
  };
}
