import {
  deferredComponent,
  isDeferredDownloadError,
} from '@platform/async-client/deferred-component';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { createDisplaySubscription } from '@platform/solid-context-client/subscription-signal';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  Alert,
  Alerts,
  Failure,
  Loading,
} from '@platform/ui-semantic-client/semantic-state';
import { quickPlayKind } from '@product/quick-play-client/quick-play-kind';
import { useTellStillPlaying } from '@product/quick-play-client/quick-start-context';
import { useDoorbellWhenCompanyAwaited } from '@product/space-doorbell-client/space-doorbell-context';
import { SpaceHomeDeck } from '@product/space-ui-client/visit';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import type { SelectedGameId } from '@product/spaces-shared/games';
import { GamesRoomAttr, ShowGameScreen } from '@product/spaces-shared/games';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  Show,
  untrack,
} from 'solid-js';
import { useGameOutlines } from './game-registry-source';
import { GameSetupModeContext } from './game-setup-mode';
import { useGamesRegistry } from './games-registry-context';
import { encodeSpaceActionKey } from './space-home-actions';
import { SpaceHomeScreenView } from './space-home-screen-view';
import { useSpaceOpenRooms } from './space-open-rooms-store';
import {
  quickPlayHref,
  SPACE_GAME_PARAM,
  SPACE_PLAY_PARAM,
  spaceDetailHref,
} from './space-routes';
import { useSpaceSessionUi } from './space-session-ui-context';
import { DefineBackButton } from './spaces-nav-context';
import { createPlayLock, PlayLockContext } from './use-game-screen';
import {
  type StoredBrowse,
  useGameDownloads,
  useOfflineGameBrowse,
} from './use-offline-game-browse';
import {
  useGameUnderWay,
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from './use-space-room-selector';
import { useSpaceViewerCan } from './use-space-viewer-can';

const SpaceDinosaurMeetup = deferredComponent(
  () => import('./dinosaur-meetup'),
  'SpaceDinosaurMeetup',
  { fallback: () => null }
);

function useOpenLinkedGame(args: {
  readonly games: readonly GameClientDefinition[];
  readonly selectedGame: () => SelectedGameId;
  readonly canSelectGame: () => boolean;
  readonly underWay: () => SelectedGameId;
  readonly onSelectGame: (game: SelectedGameId) => void;
}): void {
  const { games, selectedGame, canSelectGame, underWay, onSelectGame } = args;
  const params = useLocalSearchParams<{
    game?: string | undefined;
    play?: string | undefined;
  }>();
  const session = useSpaceSessionStatus();
  const router = useRouter();
  const sessionUi = useSpaceSessionUi();
  const tellStillPlaying = useTellStillPlaying();
  const refuse = (playing: string): void => {
    const running = games.find((game) => game.id === playing);
    if (running !== undefined) tellStillPlaying(running.title);
    router.replace(spaceDetailHref(sessionUi.spaceId));
  };
  createEffect(
    () => {
      const game = params()[SPACE_GAME_PARAM];
      if (
        game === undefined ||
        !canSelectGame() ||
        session?.readOnly ||
        session?.checking
      )
        return undefined;
      return games.find((g) => g.id === game)?.id;
    },
    (linked) => {
      if (linked === undefined || linked === untrack(selectedGame)) return;
      const toPlay = untrack(() => quickPlayKind(params()[SPACE_PLAY_PARAM]));
      const playing = toPlay === null ? null : untrack(underWay);
      if (playing !== null && playing !== linked)
        untrack(() => refuse(playing));
      else untrack(() => onSelectGame(linked));
    }
  );
}

function gameModes(
  games: readonly GameClientDefinition[],
  game: GameClientDefinition
) {
  const family = game.family ?? game.id;
  return games.flatMap((each) =>
    (each.family ?? each.id) === family && each.mode !== undefined
      ? [
          {
            key: each.id,
            label: each.mode.name,
            emblem: each.mode.emblem,
            players: each.players,
            actions: each.actions,
          },
        ]
      : []
  );
}

function HostChoosesNotice(): JSX.Element {
  return (
    <Alerts scope="page" lifetime="event">
      <Alert severity="info" dataSet={{ testid: Handles.spaceHostChoosesGame }}>
        <Trans>The host picks the game for this space.</Trans>
      </Alert>
    </Alerts>
  );
}

type GamesProps = {
  readonly games: readonly GameClientDefinition[];
  readonly canSelectGame: boolean;
  readonly chooseGame: (game: SelectedGameId, arena?: string) => void;
  readonly takeArena: (game: string) => string | undefined;
};

function OfflineGameDownloadFallback(props: {
  readonly gameTitle: string;
  readonly canSelectGame: boolean;
  readonly onRetry: () => void;
  readonly onBackToGames: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const backToGames = (): void => {
    props.onBackToGames();
    props.onRetry();
  };
  return (
    <Region purpose="recovery">
      <Show when={props.canSelectGame}>
        <DefineBackButton onPress={backToGames} label={t`Games`} />
      </Show>
      <Failure
        scope="page"
        cause="offline"
        title={t`Couldn’t open ${props.gameTitle}`}
        body={t`Connect to the internet to download this screen, then try again. Anything already saved on this device is kept.`}
        retry={{ label: t`Try again`, onClick: props.onRetry }}
        secondary={
          props.canSelectGame
            ? { label: t`Back to games`, cue: 'back', onClick: backToGames }
            : undefined
        }
      />
    </Region>
  );
}

function SelectedGameMenu(
  props: GamesProps & {
    readonly game: GameClientDefinition;
    readonly hostChooses: boolean;
    readonly offline: boolean;
    readonly onBackToGames: () => void;
  }
): JSX.Element {
  return (
    <>
      <Show when={props.hostChooses}>
        <HostChoosesNotice />
      </Show>
      <GameSetupModeContext
        value={{
          gameName: props.game.mode?.game,
          get segments() {
            return gameModes(props.games, props.game);
          },
          selected: props.game.id,
          takeArena: () => props.takeArena(props.game.id),
          get onSelect() {
            return props.canSelectGame ? props.chooseGame : undefined;
          },
        }}
      >
        <Errored
          fallback={(error, reset) => {
            const thrown = untrack(error);
            if (
              !isDeferredDownloadError(thrown) ||
              !untrack(() => props.offline)
            ) {
              throw thrown;
            }
            return (
              <OfflineGameDownloadFallback
                gameTitle={props.game.title}
                canSelectGame={props.canSelectGame}
                onRetry={reset}
                onBackToGames={props.onBackToGames}
              />
            );
          }}
        >
          <props.game.MainMenu onBackToGames={props.onBackToGames} />
        </Errored>
      </GameSetupModeContext>
    </>
  );
}

function useSelectSpaceAction(chooseGame: (game: SelectedGameId) => void): {
  readonly recentActionKeys: () => readonly string[];
  readonly onSelectAction: (gameId: string, screen: string) => void;
} {
  const rooms = useSpaceOpenRooms();
  const router = useRouter();
  const session = useSpaceSessionUi();
  const games = useGamesRegistry();
  const recentActionKeys = createDisplaySubscription(rooms.recentActions);
  const dispatch = useSpaceRoomDispatch();
  const onSelectAction = (gameId: string, screen: string): void => {
    const key = encodeSpaceActionKey(gameId, screen);
    if (rooms.recentActions.getSnapshot()[0] !== key) {
      rooms.recentActions.touch(key);
    }
    const game = games.find((item) => item.id === gameId);
    if (
      game?.actions?.some(
        (action) => action.screen === screen && action.kind === 'vs-bot'
      )
    ) {
      router.replace(quickPlayHref(session.spaceId, gameId, 'computer'));
    }
    chooseGame(gameId);
    dispatch(ShowGameScreen({ screen }));
  };
  return { recentActionKeys, onSelectAction };
}

function useBackToGames(
  shownGame: () => SelectedGameId,
  canSelectGame: () => boolean,
  showList: () => void
): {
  readonly hostChooses: () => boolean;
  readonly onBackToGames: () => void;
} {
  const [hostChooses, setHostChooses] = createSignal(() => {
    shownGame();
    return false;
  });
  const onBackToGames = (): void => {
    if (!canSelectGame()) {
      setHostChooses(true);
      return;
    }
    showList();
  };
  return { hostChooses, onBackToGames };
}

type EarlyChoice = { readonly game: string; readonly screen?: string };

function useChoiceBeforeGames(args: {
  readonly games: readonly GameClientDefinition[];
  readonly allowed: () => boolean;
  readonly shownGame: () => SelectedGameId;
  readonly open: (choice: EarlyChoice) => void;
}) {
  const outlines = useGameOutlines();
  const params = useLocalSearchParams<{ game?: string | undefined }>();
  const [held, setHeld] = createSignal<EarlyChoice | null>(null);
  const waiting = () => args.games.length === 0 && outlines.length > 0;
  createEffect(
    () => (waiting() ? null : held()),
    (choice) => {
      if (choice === null) return;
      setHeld(null);
      if (untrack(args.allowed)) untrack(() => args.open(choice));
    }
  );
  const choose = (choice: EarlyChoice): void => {
    if (untrack(waiting)) setHeld(choice);
    else args.open(choice);
  };
  return {
    choose,
    homeGames: () => (waiting() ? outlines : args.games),
    opening: (): string | undefined => {
      const choice = held();
      if (choice === null) return undefined;
      return choice.screen === undefined
        ? choice.game
        : encodeSpaceActionKey(choice.game, choice.screen);
    },
    openingGame: () =>
      waiting() &&
      (args.shownGame() !== null || params()[SPACE_GAME_PARAM] !== undefined),
  };
}

function useGameMenu(browse: StoredBrowse) {
  const games = useGamesRegistry();
  const selectedGame = useSpaceRoomSelector(GamesRoomAttr.selected.from);
  const gameUnderWay = useGameUnderWay();
  const lock = createPlayLock();
  const {
    shownGame,
    chooseGame: select,
    showList,
  } = useOfflineGameBrowse(selectedGame, browse);
  const chooseGame = (id: SelectedGameId) => {
    if (!lock.held()) select(id);
  };
  const { recentActionKeys, onSelectAction } = useSelectSpaceAction(chooseGame);
  const sessionUi = useSpaceSessionUi();
  const viewerCan = useSpaceViewerCan(() => sessionUi.spaceId);
  const canSelectGame = () => viewerCan.chooseGame;
  const { hostChooses, onBackToGames } = useBackToGames(
    shownGame,
    canSelectGame,
    () => {
      if (!lock.held()) showList();
    }
  );
  useOpenLinkedGame({
    games,
    selectedGame: shownGame,
    canSelectGame,
    underWay: () => gameUnderWay() ?? (lock.held() ? shownGame() : null),
    onSelectGame: chooseGame,
  });
  const selectedMenu = createMemo(
    () => games.find((g) => g.id === shownGame()) ?? null
  );
  const early = useChoiceBeforeGames({
    games,
    allowed: canSelectGame,
    shownGame,
    open: ({ game, screen }) => {
      if (screen === undefined) chooseGame(game);
      else if (!lock.held()) onSelectAction(game, screen);
    },
  });
  const downloads = useGameDownloads(
    () => early.openingGame() || early.opening() !== undefined
  );
  return {
    ...downloads,
    early,
    lock,
    selectedMenu,
    games,
    viewerCan,
    chooseGame,
    recentActionKeys,
    canSelectGame,
    hostChooses,
    onBackToGames,
  };
}

function arenaSelection(chooseGame: (game: SelectedGameId) => void) {
  let pending: { game: SelectedGameId; arena: string } | undefined;
  const chooseMode = (game: SelectedGameId, arena?: string) => {
    pending = arena === undefined ? undefined : { game, arena };
    chooseGame(game);
  };
  const takeArena = (game: string) => {
    const choice = pending;
    pending = undefined;
    return choice && choice.game === game ? choice.arena : undefined;
  };
  return { chooseMode, takeArena };
}

/** Lets the people in a space choose the game they will play together. */
export function GamesMainMenu(props: {
  readonly browse: StoredBrowse;
}): JSX.Element {
  const {
    early,
    lock,
    selectedMenu,
    games,
    offline,
    canDownload,
    viewerCan,
    chooseGame,
    recentActionKeys,
    canSelectGame,
    hostChooses,
    onBackToGames,
  } = useGameMenu(props.browse);
  const { chooseMode, takeArena } = arenaSelection(chooseGame);
  const showingHome = () => selectedMenu() === null && !early.openingGame();
  useDoorbellWhenCompanyAwaited(showingHome);
  return (
    <PlayLockContext value={lock}>
      <SpaceHomeDeck
        showingHome={showingHome}
        home={() => (
          <SpaceHomeScreenView
            companions={<SpaceDinosaurMeetup active={showingHome()} />}
            games={early.homeGames()}
            offline={offline()}
            canDownload={canDownload()}
            can={viewerCan}
            roleKnown={viewerCan.roleKnown}
            onSelectGame={(game) => early.choose({ game })}
            opening={early.opening()}
            recentActionKeys={recentActionKeys()}
            onSelectAction={(game, screen) => early.choose({ game, screen })}
          />
        )}
      >
        <Show when={early.openingGame()}>
          <Loading scope="page" dataSet={{ testid: Handles.spaceLoading }} />
        </Show>
        <Show when={selectedMenu()} keyed>
          {(game) => (
            <SelectedGameMenu
              games={games}
              game={game}
              canSelectGame={canSelectGame()}
              chooseGame={chooseMode}
              takeArena={takeArena}
              hostChooses={hostChooses()}
              offline={offline()}
              onBackToGames={onBackToGames}
            />
          )}
        </Show>
      </SpaceHomeDeck>
    </PlayLockContext>
  );
}
