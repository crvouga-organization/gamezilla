import { deferredComponent } from '@platform/async-client/deferred-component';
import { useShownChoice } from '@platform/clock-client/shown-choice';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { createDisplaySubscription } from '@platform/solid-context-client/subscription-signal';
import { useLocalSearchParams } from '@platform/ui-semantic-client/semantic-navigation';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { useDoorbellWhenCompanyAwaited } from '@product/space-doorbell-client/space-doorbell-context';
import { SpaceHomeDeck } from '@product/space-ui-client/visit';
import type { GameClientDefinition } from '@product/spaces-shared/game';
import { GAME_HOME_SCREEN, GamesRoomAttr } from '@product/spaces-shared/games';
import type {
  SpaceModeCatalog,
  SpaceModeDefinition,
  SpaceModeOutline,
} from '@product/spaces-shared/space-mode';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  isPending,
  latest,
  Show,
  untrack,
} from 'solid-js';
import { useGamesRegistry } from './games-registry-context';
import { recentGameForMode } from './space-home-actions';
import {
  type SpaceHomeMode,
  SpaceHomeScreenView,
} from './space-home-screen-view';
import {
  hasAnyDeepLink,
  type LinkParams,
  useArenaSelection,
  useLinkedModeOnItsWay,
  useOpenLinkedMode,
} from './space-mode-links';
import { ActiveSpaceModeContent } from './space-mode-stage';
import {
  useSpaceModeCatalog,
  useSpaceModeOutlineCatalog,
} from './space-modes-context';
import { useSpaceOpenRooms } from './space-open-rooms-store';
import { useSpaceSessionUi } from './space-session-ui-context';
import {
  createPlayLock,
  GameScreenProvider,
  PlayLockContext,
  useVisitedGameScreen,
} from './use-game-screen';
import {
  type StoredBrowse,
  useGameDownloads,
  useOfflineGameBrowse,
} from './use-offline-game-browse';
import {
  useGameUnderWay,
  useSpaceRoomSelector,
} from './use-space-room-selector';
import { useSpaceViewerCan } from './use-space-viewer-can';

const SpaceDinosaurMeetup = deferredComponent(
  () => import('./dinosaur-meetup'),
  'SpaceDinosaurMeetup',
  { fallback: () => null }
);

function outlineHomeModes(
  modes: readonly SpaceModeOutline[]
): readonly SpaceHomeMode[] {
  return modes.map((mode) => ({
    id: mode.id,
    group: mode.group,
    subject: mode.subject,
    label: mode.label(),
    caption: mode.caption?.(),
    local: mode.roomScope === 'local',
  }));
}

function liveHomeModes(
  modes: readonly SpaceModeDefinition[],
  games: readonly GameClientDefinition[]
): readonly SpaceHomeMode[] {
  return modes.map((mode) => {
    const Status = mode.Status;
    return {
      id: mode.id,
      group: mode.group,
      subject: mode.subject,
      label: mode.label(),
      caption: mode.caption?.(),
      status: Status === undefined ? undefined : <Status games={games} />,
      local: mode.roomScope === 'local',
    };
  });
}

function useChoiceBeforeModes(args: {
  readonly games: readonly GameClientDefinition[];
  readonly catalog: Accessor<SpaceModeCatalog>;
  readonly allowed: Accessor<boolean>;
  readonly shownScreen: Accessor<string>;
  readonly open: (modeId: string) => void;
}) {
  const outlineCatalog = useSpaceModeOutlineCatalog();
  const params = useLocalSearchParams<LinkParams>();
  const [held, setHeld] = createSignal<string | null>(null);
  const waiting = () =>
    args.games.length === 0 && outlineCatalog().availableModes.length > 0;
  createSteadyEffect(
    () => (waiting() ? null : held()),
    (modeId) => {
      if (modeId === null) return;
      setHeld(null);
      if (untrack(args.allowed)) untrack(() => args.open(modeId));
    }
  );
  const choose = (modeId: string): void => {
    if (untrack(waiting)) setHeld(modeId);
    else args.open(modeId);
  };
  const homeModes = createMemo<readonly SpaceHomeMode[]>(() =>
    waiting()
      ? outlineHomeModes(outlineCatalog().availableModes)
      : liveHomeModes(args.catalog().availableModes, args.games)
  );
  return {
    choose,
    homeModes,
    opening: () => held() ?? undefined,
    openingMode: () =>
      waiting() &&
      (args.shownScreen() !== GAME_HOME_SCREEN ||
        hasAnyDeepLink(params(), outlineCatalog())),
  };
}

function defaultGameForMode(
  catalog: SpaceModeCatalog,
  modeId: string,
  preferred: string | null | undefined,
  recentKeys: readonly string[]
): GameClientDefinition | undefined {
  const entry = catalog.entry(modeId);
  if (entry === undefined) return undefined;
  return catalog.defaultGame(
    entry.mode.id,
    preferred,
    recentGameForMode(
      recentKeys,
      entry.mode.id,
      entry.mode.subScreens,
      (gameId) => entry.hasGame(gameId)
    )
  );
}

function useSpaceModeHost(browse: StoredBrowse) {
  const games = useGamesRegistry();
  const catalog = useSpaceModeCatalog();
  const outlineCatalog = useSpaceModeOutlineCatalog();
  const recentActionKeys = createDisplaySubscription(
    useSpaceOpenRooms().recentActions
  );
  const gameUnderWay = useGameUnderWay();
  const lock = createPlayLock();
  const offlineBrowse = useOfflineGameBrowse(
    useSpaceRoomSelector(GamesRoomAttr.screen.from),
    useSpaceRoomSelector(GamesRoomAttr.selected.from),
    browse
  );
  const viewerCan = useSpaceViewerCan(() => useSpaceSessionUi().spaceId);
  const canSelect = () => viewerCan.chooseGame;
  const openMode = (modeId: string, explicitGame?: string): void => {
    if (lock.held()) return;
    const game = defaultGameForMode(
      catalog(),
      modeId,
      explicitGame ?? offlineBrowse.shownGame(),
      recentActionKeys()
    );
    if (game !== undefined) offlineBrowse.chooseMode(modeId, game.id);
  };
  useOpenLinkedMode({
    games,
    catalog,
    shownScreen: offlineBrowse.shownScreen,
    shownGame: offlineBrowse.shownGame,
    recentKeys: recentActionKeys,
    canSelect,
    underWay: () =>
      gameUnderWay() ?? (lock.held() ? offlineBrowse.shownGame() : null),
    openMode,
  });
  const early = useChoiceBeforeModes({
    games,
    catalog,
    allowed: canSelect,
    shownScreen: offlineBrowse.shownScreen,
    open: openMode,
  });
  return {
    ...useGameDownloads(
      () => early.openingMode() || early.opening() !== undefined
    ),
    games,
    catalog,
    outlineCatalog,
    recentActionKeys,
    offlineBrowse,
    viewerCan,
    canSelect,
    lock,
    early,
    openMode,
  };
}

type SpaceModeHost = ReturnType<typeof useSpaceModeHost>;

function useActiveModeEntry(host: SpaceModeHost) {
  const visited = useVisitedGameScreen();
  const [localGame, setLocalGame] = createSteadySignal(
    () => [visited.screen(), host.offlineBrowse.shownGame()],
    (): string | null => null
  );
  const active = createMemo(() => {
    const screen = visited.screen();
    if (screen === GAME_HOME_SCREEN) return null;
    const entry = host.catalog().entry(screen);
    if (entry === undefined) return null;
    const game = defaultGameForMode(
      host.catalog(),
      entry.mode.id,
      localGame() ?? host.offlineBrowse.shownGame(),
      host.recentActionKeys()
    );
    return game === undefined ? null : { entry, game };
  });
  const { chooseModeGame, takeArena } = useArenaSelection((gameId) => {
    const current = untrack(active);
    if (current === null) return;
    if (untrack(host.canSelect)) host.openMode(current.entry.mode.id, gameId);
    else if (current.entry.mode.roomScope === 'local') setLocalGame(gameId);
  });
  return { visited, active, chooseModeGame, takeArena };
}

function prepareSpaceMode(host: SpaceModeHost, modeId: string): void {
  const entry = host.catalog().entry(modeId);
  if (entry !== undefined) {
    const preferred = defaultGameForMode(
      host.catalog(),
      entry.mode.id,
      host.offlineBrowse.shownGame(),
      host.recentActionKeys()
    );
    void entry.mode.preload?.(preferred).catch(() => undefined);
    return;
  }
  if (!host.canDownload()) return;
  const outlineEntry = host.outlineCatalog().entry(modeId);
  for (const outline of outlineEntry?.games ?? [])
    void outline.preloadMenu?.().catch(() => undefined);
}

function selectSpaceMode(
  host: SpaceModeHost,
  showOwn: (modeId: string) => void,
  modeId: string
): void {
  if (host.canSelect()) {
    host.early.choose(modeId);
    return;
  }
  const mode =
    host.catalog().entry(modeId)?.mode ??
    host.outlineCatalog().entry(modeId)?.mode;
  if (mode?.roomScope === 'local') showOwn(modeId);
}

function SpaceModeHomeView(props: {
  readonly host: SpaceModeHost;
  readonly showingHome: Accessor<boolean>;
  readonly opening: Accessor<string | undefined>;
  readonly onSelectMode: (modeId: string) => void;
}): JSX.Element {
  return (
    <SpaceHomeScreenView
      companions={<SpaceDinosaurMeetup active={props.showingHome()} />}
      modes={props.host.early.homeModes()}
      offline={props.host.offline()}
      canDownload={props.host.canDownload()}
      can={props.host.viewerCan}
      roleKnown={props.host.viewerCan.roleKnown}
      onSelectMode={props.onSelectMode}
      onPrepareMode={(modeId) => prepareSpaceMode(props.host, modeId)}
      opening={props.opening()}
    />
  );
}

function SpaceModeStage(props: { readonly host: SpaceModeHost }): JSX.Element {
  const { host } = props;
  const [easyBot, setEasyBot] = createSignal(false);
  const shownChoice = useShownChoice();
  const { visited, active, chooseModeGame, takeArena } =
    useActiveModeEntry(host);
  const showingHome = () => active() === null && !host.early.openingMode();
  const opening = (): string | undefined =>
    host.early.opening() ??
    shownChoice.opening() ??
    (isPending(visited.screen) ? latest(visited.screen) : undefined);
  useDoorbellWhenCompanyAwaited(showingHome);
  useLinkedModeOnItsWay({
    games: host.games,
    allowed: () => host.canSelect() || host.viewerCan.showScreen,
    shownScreen: visited.screen,
    shownGame: () => active()?.game.id,
  });
  const renderKey = () => {
    const current = active();
    return current ? current.entry.mode.id : null;
  };
  const onSelectMode = (modeId: string) =>
    shownChoice.openAfterShowing(modeId, () =>
      selectSpaceMode(host, visited.showOwn, modeId)
    );
  return (
    <SpaceHomeDeck
      showingHome={showingHome}
      home={() => (
        <SpaceModeHomeView
          host={host}
          showingHome={showingHome}
          opening={opening}
          onSelectMode={onSelectMode}
        />
      )}
    >
      <Show when={host.early.openingMode()}>
        <Loading scope="page" dataSet={{ testid: Handles.spaceLoading }} />
      </Show>
      <Show when={renderKey()} keyed>
        {(_key) => (
          <ActiveSpaceModeContent
            active={active}
            catalog={host.catalog}
            canSelect={host.canSelect}
            chooseGame={chooseModeGame}
            takeArena={takeArena}
            offline={host.offline}
            easyBot={easyBot}
            requestEasyBot={() => setEasyBot(true)}
            clearEasyBot={() => setEasyBot(false)}
          />
        )}
      </Show>
    </SpaceHomeDeck>
  );
}

/** Mode-first root of a space: modes at root, game chosen as a parameter per mode. */
export function GamesMainMenu(props: {
  readonly browse: StoredBrowse;
}): JSX.Element {
  const host = useSpaceModeHost(props.browse);
  return (
    <PlayLockContext value={host.lock}>
      <GameScreenProvider
        game={host.offlineBrowse.shownGame()}
        sharedScreen={host.offlineBrowse.shownScreen}
        canShow={() => host.viewerCan.showScreen}
        onShowScreen={host.offlineBrowse.showScreen}
        onOpenMode={host.openMode}
      >
        <SpaceModeStage host={host} />
      </GameScreenProvider>
    </PlayLockContext>
  );
}
