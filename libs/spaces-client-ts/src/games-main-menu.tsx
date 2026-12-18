import type { GameClientDefinition } from '@libs/spaces-shared-ts/game';
import type { SelectedGameId } from '@libs/spaces-shared-ts/games';
import { GamesRoomAttr, ShowGameScreen } from '@libs/spaces-shared-ts/games';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { isDeferredDownloadError } from '@pkgs/async-root-client-ts/deferred-component';
import { createOriginAvailabilitySnapshot } from '@pkgs/http-client-client-ts/solid';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createSubscriptionSignal } from '@pkgs/solid-context-client-ts/subscription-signal';
import { SpaceHomeDeck } from '@pkgs/space-ui-client-ts/visit';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useLocalSearchParams } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Region } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import {
  Alert,
  Alerts,
  Failure,
} from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Errored,
  Show,
  untrack,
} from 'solid-js';
import { GameSetupModeContext } from './game-setup-mode';
import { useGamesRegistry } from './games-registry-context';
import { encodeSpaceActionKey } from './space-home-actions';
import { SpaceHomeScreenView } from './space-home-screen-view';
import { useSpaceOpenRooms } from './space-open-rooms-store';
import { SPACE_GAME_PARAM } from './space-routes';
import { useSpaceSessionUi } from './space-session-ui-context';
import { DefineBackButton } from './spaces-nav-context';
import { createPlayLock, PlayLockContext } from './use-game-screen';
import {
  type StoredBrowse,
  useOfflineGameBrowse,
} from './use-offline-game-browse';
import {
  useSpaceRoomDispatch,
  useSpaceRoomSelector,
} from './use-space-room-selector';
import { useSpaceViewerCan } from './use-space-viewer-can';

function useOpenLinkedGame(
  games: readonly GameClientDefinition[],
  selectedGame: () => SelectedGameId,
  canSelectGame: () => boolean,
  onSelectGame: (game: SelectedGameId) => void
): void {
  const params = useLocalSearchParams<{ game?: string | undefined }>();
  const session = useSpaceSessionStatus();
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
      if (linked !== undefined && linked !== untrack(selectedGame))
        untrack(() => onSelectGame(linked));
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
      ? [{ key: each.id, label: each.mode.name }]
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
  readonly chooseGame: (game: SelectedGameId) => void;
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
            ? { label: t`Back to games`, onClick: backToGames }
            : undefined
        }
      />
    </Region>
  );
}

function SelectedGameMenu(
  props: GamesProps & {
    readonly game: GameClientDefinition;
    readonly takeShortcut: () => string | undefined;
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
          segments: gameModes(props.games, props.game),
          selected: props.game.id,
          takeShortcut: props.takeShortcut,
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
  readonly takeShortcut: (game: string) => string | undefined;
  readonly onSelectAction: (gameId: string, screen: string) => void;
} {
  const rooms = useSpaceOpenRooms();
  const recentActionKeys = createSubscriptionSignal(rooms.recentActions);
  const dispatch = useSpaceRoomDispatch();
  let shortcut: { gameId: string; screen: string } | undefined;
  const takeShortcut = (game: string) => {
    const next = shortcut;
    shortcut = undefined;
    return next?.gameId === game ? next.screen : undefined;
  };
  const onSelectAction = (gameId: string, screen: string): void => {
    const key = encodeSpaceActionKey(gameId, screen);
    if (rooms.recentActions.getSnapshot()[0] !== key) {
      rooms.recentActions.touch(key);
    }
    shortcut = { gameId, screen };
    chooseGame(gameId);
    dispatch(ShowGameScreen({ screen }));
  };
  return { recentActionKeys, onSelectAction, takeShortcut };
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

function useGameMenu(browse: StoredBrowse) {
  const games = useGamesRegistry();
  const engine = useSyncEngine();
  const origin = createOriginAvailabilitySnapshot();
  const selectedGame = useSpaceRoomSelector(GamesRoomAttr.selected.from);
  const lock = createPlayLock();
  const {
    shownGame,
    chooseGame: select,
    showList,
  } = useOfflineGameBrowse(selectedGame, browse);
  const chooseGame = (id: SelectedGameId) => {
    if (!lock.held()) select(id);
  };
  const { recentActionKeys, onSelectAction, takeShortcut } =
    useSelectSpaceAction(chooseGame);
  const sessionUi = useSpaceSessionUi();
  const viewerCan = useSpaceViewerCan(() => sessionUi.spaceId);
  const canSelectGame = () => viewerCan.chooseGame;
  const offline = (): boolean =>
    !engine.status().online || origin().phase !== 'available';
  const { hostChooses, onBackToGames } = useBackToGames(
    shownGame,
    canSelectGame,
    () => {
      if (!lock.held()) showList();
    }
  );
  useOpenLinkedGame(games, shownGame, canSelectGame, chooseGame);
  const selectedMenu = createMemo(
    () => games.find((g) => g.id === shownGame()) ?? null
  );
  return {
    lock,
    selectedMenu,
    games,
    offline,
    viewerCan,
    chooseGame,
    recentActionKeys,
    onSelectAction,
    takeShortcut,
    canSelectGame,
    hostChooses,
    onBackToGames,
  };
}

export function GamesMainMenu(props: {
  readonly browse: StoredBrowse;
}): JSX.Element {
  const {
    lock,
    selectedMenu,
    games,
    offline,
    viewerCan,
    chooseGame,
    recentActionKeys,
    onSelectAction,
    takeShortcut,
    canSelectGame,
    hostChooses,
    onBackToGames,
  } = useGameMenu(props.browse);
  return (
    <PlayLockContext value={lock}>
      <SpaceHomeDeck
        showingHome={() => selectedMenu() === null}
        home={() => (
          <SpaceHomeScreenView
            games={games}
            offline={offline()}
            can={viewerCan}
            roleKnown={viewerCan.roleKnown}
            onSelectGame={chooseGame}
            recentActionKeys={recentActionKeys()}
            onSelectAction={(game, screen) => {
              if (!lock.held()) onSelectAction(game, screen);
            }}
          />
        )}
      >
        <Show when={selectedMenu()} keyed>
          {(game) => (
            <SelectedGameMenu
              games={games}
              game={game}
              takeShortcut={() => takeShortcut(game.id)}
              canSelectGame={canSelectGame()}
              chooseGame={chooseGame}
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
