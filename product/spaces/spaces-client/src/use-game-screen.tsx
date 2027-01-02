import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useOutcome } from '@platform/ui-semantic-client/semantic-action';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import {
  GAME_HOME_SCREEN,
  GamesRoomAttr,
  SelectGame,
  ShowGameScreen,
} from '@product/spaces-shared/games';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createMemo,
  onCleanup,
  untrack,
  useContext,
} from 'solid-js';
import { encodeSpaceActionKey } from './space-home-actions';
import { useSpaceModeCatalog } from './space-modes-context';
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
  readonly openMode: (modeId: string, gameId?: string) => void;
};
const ScreenContext = createContext<VisitedGameScreen | null>(null);

function useRecordShownScreen(
  screen: Accessor<string>,
  game: Accessor<string | null>,
  space: Accessor<string | null>
): void {
  const catalog = useSpaceModeCatalog();
  const rooms = useSpaceOpenRooms();
  createSteadyEffect(
    () => {
      const shown = screen();
      const id = game();
      const recordable =
        id !== null &&
        shown !== GAME_HOME_SCREEN &&
        catalog().entry(shown) !== undefined;
      return [space(), id, shown, recordable] as const;
    },
    ([spaceId, gameId, shown, recordable]) => {
      if (spaceId !== null && gameId !== null)
        rooms.history.visit(spaceId, gameId, shown);
      if (!recordable || gameId === null) return;
      const key = encodeSpaceActionKey(gameId, shown);
      if (rooms.recentActions.getSnapshot()[0] !== key) {
        rooms.recentActions.touch(key);
      }
    }
  );
}

function useHostLeads(): () => void {
  const { t } = useLingui();
  const tell = useOutcome();
  return () => {
    tell({
      result: 'deferred',
      message: t`The host leads this space. You follow along.`,
      testId: Handles.spaceHostLeads,
    });
  };
}

type VisitedArgs = {
  readonly game: Accessor<string | null>;
  readonly shared: GameScreen;
  readonly space: Accessor<string | null>;
  readonly lead: (screen: string) => void;
  readonly openMode: (modeId: string, gameId?: string) => void;
  readonly canShow: Accessor<boolean>;
};

function usePersonalScreen(args: VisitedArgs) {
  const session = useSpaceSessionStatus();
  const [personal, setPersonal] = createSteadySignal(
    () => [args.shared.screen(), args.space(), args.game()],
    (): string | null => null
  );
  createSteadyEffect(
    () => session?.readOnly ?? false,
    (following) => {
      if (following) setPersonal(null);
    }
  );
  const screen = createMemo(() =>
    session?.readOnly
      ? args.shared.screen()
      : (personal() ?? args.shared.screen())
  );
  useRecordShownScreen(screen, args.game, args.space);
  return { session, personal, setPersonal, screen };
}

function useVisitedNavigation(args: VisitedArgs): VisitedGameScreen {
  const { shared, lead } = args;
  const lock = useContext(PlayLockContext);
  const { session, personal, setPersonal, screen } = usePersonalScreen(args);
  const blocked = () => untrack(() => session?.readOnly) || lock?.held();
  const setLocal = (next: string): void => {
    setPersonal(next === untrack(shared.screen) ? null : next);
  };
  const show = (next: string): void => {
    if (lock?.held()) return;
    if (untrack(personal) === null) {
      if (!untrack(args.canShow)) {
        lead(next);
        return;
      }
      if (!untrack(() => session?.readOnly)) lead(next);
      return;
    }
    if (!untrack(() => session?.readOnly)) setLocal(next);
  };
  return {
    screen,
    show,
    showOwn: (next: string) => {
      if (blocked()) return;
      if (untrack(args.canShow)) show(next);
      else setLocal(next);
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
    openMode: (modeId: string, gameId?: string) => {
      if (blocked()) return;
      if (untrack(args.canShow)) {
        setPersonal(null);
        args.openMode(modeId, gameId);
      } else {
        setLocal(modeId);
      }
    },
  };
}

/** Spectators can leave a board locally without moving the room. */
export function GameScreenProvider(props: {
  readonly game: string | null;
  readonly sharedScreen?: Accessor<string> | undefined;
  readonly canShow?: Accessor<boolean> | undefined;
  readonly onShowScreen?: ((screen: string) => void) | undefined;
  readonly onOpenMode?: ((modeId: string, gameId?: string) => void) | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const fallback = useSharedGameScreen();
  const shared: GameScreen = {
    screen: () => props.sharedScreen?.() ?? fallback.screen(),
    show: (next) => (props.onShowScreen ?? fallback.show)(next),
    showChoices: () => (props.onShowScreen ?? fallback.show)(GAME_HOME_SCREEN),
  };
  const space = useSpaceRoomSessionId();
  const canShow =
    props.canShow ??
    useSpaceCan(() => space() ?? '', PERMISSION.spacesShowScreen);
  const tellHostLeads = useHostLeads();
  const navigation = useVisitedNavigation({
    game: () => props.game,
    shared,
    space,
    lead: (next) => {
      if (next === untrack(shared.screen)) return;
      if (untrack(canShow)) shared.show(next);
      else tellHostLeads();
    },
    openMode: (modeId, gameId) => {
      if (props.onOpenMode) props.onOpenMode(modeId, gameId);
      else shared.show(modeId);
    },
    canShow,
  });
  return <ScreenContext value={navigation}>{props.children}</ScreenContext>;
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
  const visited = useContext(ScreenContext);
  const navigation = visited ?? useSharedGameScreen();
  return (game, screen) => {
    if (lock?.held()) return;
    if (untrack(selected) === game) {
      navigation.show(screen);
      return;
    }
    if (intent === 'restore') return;
    if (visited !== null) visited.openMode(screen, game);
    else dispatch(SelectGame({ game, screen }));
  };
}
