import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  isFinished,
  stakesOf,
} from '@libs/game-matchmaking-shared-ts/game-state';
import { matchTurnLimit } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import { multiplayerSideOf } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { DenialModal } from '@libs/permissions-client-ts/denial-modal';
import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import { useDecisionRead } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { useSpacePresence } from '@libs/spaces-client-ts/public-use-space-presence';
import { useHasSpaceRoomSession } from '@libs/spaces-client-ts/space-room-context';
import { useModeVisit } from '@libs/spaces-client-ts/use-mode-visit';
import { useSpaceRoomStatusField } from '@libs/spaces-client-ts/use-space-room-selector';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  useGameGoal,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GameArrival } from '@pkgs/turn-game-shared-ts/game-presentation';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import {
  MatchmakingConfirmView,
  MatchmakingPlayView,
  type MatchmakingScreenViewProps,
  MatchmakingSetupView,
} from './matchmaking-screen-view';
import { MultiplayerBoard, MultiplayerGameStatus } from './multiplayer-board';
import type { MultiplayerGameView } from './multiplayer-game-view';
import { multiplayerResultShown } from './multiplayer-outcome';
import {
  MultiplayerSetupActions,
  MultiplayerSetupBoard,
  SetupStatusLine,
} from './multiplayer-private-setup';
import { useMultiplayerRatings } from './multiplayer-ratings';
import { useMatchmakingSearchExtras } from './multiplayer-search-board';
import { searchYou } from './multiplayer-search-you';
import { createOptimisticMatchmaking } from './optimistic-matchmaking';
import { useReturnInsteadOfSeeking } from './return-to-game-offer';
import { useDeadlineSettle } from './use-deadline-settle';
import {
  useClockCountdown,
  useLowOnTime,
  useLowOnTimeWarning,
} from './use-low-on-time';
import { useMatchNavigation } from './use-match-navigation';
import {
  type SimulationReport,
  useMatchedCues,
  useRatingChangeCue,
} from './use-matched-cues';
import { useMatchedGameReady } from './use-matched-game-ready';
import { useMultiplayerControls } from './use-multiplayer-controls';
import { useMultiplayerData } from './use-multiplayer-data';
import {
  useMultiplayerGameCommands,
  useMultiplayerGameView,
} from './use-multiplayer-game-view';
import { useMultiplayerHand } from './use-multiplayer-hand';
import { useMultiplayerPrivateSetup } from './use-multiplayer-private-setup';
import { useMultiplayerSearch } from './use-multiplayer-search';
import {
  useMultiplayerConfirm,
  useMultiplayerFind,
  useMultiplayerStage,
} from './use-multiplayer-stage';
import type { OwnBoard } from './use-own-board';
import { useOwnBoard } from './use-own-board';

export type ScreenProps = {
  readonly title: string;
  readonly data: ReturnType<typeof useMultiplayerData>;
  readonly controls: ReturnType<typeof useMultiplayerControls>;
  readonly view: OwnBoard;
  readonly onLeave: () => void;
  readonly onBackFromBoard: (personal: boolean) => void;
};

const ALLOWED: Decision = { allowed: true, policyVersion: '' };

function useDenial(
  decision: () => Decision | null,
  testId: string
): () => ReturnType<ReturnType<typeof useDenialView>> | undefined {
  const view = useDenialView({
    get decision() {
      return decision() ?? ALLOWED;
    },
    testId,
  });
  return () => {
    const current = decision();
    return current === null || current.allowed ? undefined : view();
  };
}

function useMultiplayerAccess(
  data: ScreenProps['data'],
  unfinishedLoading: () => boolean
) {
  const presence = useSpacePresence(() => data.spaceId() ?? '');
  const watch = useDecisionRead(PERMISSION.gameMultiplayerWatch, () => {
    const current = presence();
    return {
      spacePresence: current.status === 'loading' ? null : current.role,
    };
  });
  const search = useDecisionRead(PERMISSION.matchmakingView);
  const read = () =>
    data.stored() !== null || !data.seeksForSpace() ? watch : search;
  const needsUnfinished = () =>
    data.stored() === null &&
    data.search()?.standing !== 'waiting' &&
    data.seeksForSpace();
  const pending = () =>
    data.scopeLoading() ||
    presence().status === 'loading' ||
    read().isLoading() ||
    (needsUnfinished() && unfinishedLoading());
  const denial = useDenial(
    () => (pending() ? null : read().decision()),
    'multiplayer-access-denial'
  );
  return { pending, denial };
}

function LowOnTimeWarning(props: {
  readonly game: MultiplayerGame;
  readonly myId: string;
}): JSX.Element {
  const low = useLowOnTime(() => props.game);
  useLowOnTimeWarning({
    game: () => props.game,
    myId: () => props.myId,
    low,
  });
  useClockCountdown({
    game: () => props.game,
    myId: () => props.myId,
  });
  useRatingChangeCue({
    game: () => props.game,
    myId: () => props.myId,
  });
  return null;
}

function MatchBoard(
  props: { readonly match: Pick<ScreenProps, 'data' | 'controls' | 'view'> } & {
    readonly preparation: JSX.Element;
    readonly feedback?: JSX.Element;
    readonly hand: ReturnType<typeof useMultiplayerHand>;
    readonly setup: ReturnType<typeof useMultiplayerPrivateSetup>;
    readonly onBoardLine: (line: string | null) => void;
    readonly onSimulation: (report: SimulationReport) => void;
    readonly arrival: GameArrival | null;
  }
): JSX.Element {
  const sync = useSyncEngine();
  return (
    <Show when={props.match.data.game()}>
      {(game) => (
        <MultiplayerBoard
          ownSetup={props.setup.own()}
          ownHand={props.hand.hand()}
          game={game()}
          room={props.match.data.room()}
          myId={props.match.data.myId()}
          connected={sync.status().online}
          moving={props.match.controls.moving()}
          syncKey={props.match.controls.boardSync()}
          arrival={props.arrival}
          view={props.match.view}
          preparation={props.preparation}
          feedback={props.feedback}
          onBoardLine={props.onBoardLine}
          onSimulation={props.onSimulation}
          onMove={props.match.controls.play}
        />
      )}
    </Show>
  );
}

function useGameDeadline(props: ScreenProps) {
  const sync = useSyncEngine();
  const rules = useTurnGames();
  useDeadlineSettle({
    game: props.data.current,
    stored: props.data.stored,
    online: () => sync.status().online,
    turnLimited: () => {
      const game = props.data.current();
      return game !== null && matchTurnLimit(game, rules) !== null;
    },
    settle: props.controls.settle,
    refresh: sync.refreshQueries,
  });
}

export function useMultiplayerScreen(props: ScreenProps) {
  useGameDeadline(props);
  const { denial, pending } = useMultiplayerAccess(
    props.data,
    props.controls.unfinishedLoading
  );
  const stage = useMultiplayerStage(
    props.data,
    () => denial() !== undefined,
    pending
  );
  const goal = useGameGoal();
  const ratings = useMultiplayerRatings(props.data.gameId, props.data.ratings);
  const simulated = createSignal<SimulationReport | null>(null);
  const arrival = useMatchedCues({
    game: props.data.game,
    myId: props.data.myId,
    view: props.view,
    simulation: simulated[0],
  });
  const sync = useSyncEngine();
  const gameView = useMultiplayerGameView(
    props.data,
    props.view,
    () => sync.status().online
  );
  return {
    denial,
    arrival,
    stage,
    goal: () => goal(props.data.gameId()),
    result: () => {
      const game = props.data.game();
      return game === null || game.outcome === 'ongoing'
        ? undefined
        : multiplayerResultShown(game, props.data.myId());
    },
    confirm: useMultiplayerConfirm(
      props.data,
      props.controls,
      () => gameView()?.leave ?? null
    ),
    search: useMultiplayerSearch(
      props.data.search,
      props.data.ratings,
      props.data.seeksForSpace
    ),
    ratings,
    hand: useMultiplayerHand(props.data.game, props.data.myId),
    setup: useMultiplayerPrivateSetup(props.data.game, props.data.myId),
    finding: useMultiplayerFind(props.data, ratings),
    returnToGame: useReturnInsteadOfSeeking(props.controls.returnInstead),
    game: gameView,
    boardLine: createSignal<string | null>(null),
    simulated,
  };
}

function MatchStatus(
  props: Pick<ScreenProps, 'data'> & {
    readonly boardLine: string | null;
    readonly opponent: MultiplayerGameView['opponent'];
  }
): JSX.Element {
  return (
    <Show when={props.data.game()}>
      {(game) => (
        <MultiplayerGameStatus
          game={game()}
          myId={props.data.myId()}
          boardLine={props.boardLine}
          opponent={props.opponent}
        />
      )}
    </Show>
  );
}

function setupSlots(
  data: ScreenProps['data'],
  setup: ReturnType<typeof useMultiplayerPrivateSetup>,
  controls: ScreenProps['controls']
): MatchmakingScreenViewProps['setup'] {
  return {
    get pending() {
      return setup.isLoading();
    },
    get board() {
      return (
        <Show when={data.game()}>
          {(game) => <MultiplayerSetupBoard game={game()} setup={setup} />}
        </Show>
      );
    },
    get actions() {
      return (
        <MultiplayerSetupActions
          setup={setup}
          onChoose={controls.chooseSetup}
        />
      );
    },
    get status() {
      return (
        <Show when={data.game()}>
          {(game) => <SetupStatusLine game={game()} setup={setup} />}
        </Show>
      );
    },
  };
}

function MatchBoardSlot(props: {
  readonly match: ScreenProps;
  readonly screen: ReturnType<typeof useMultiplayerScreen>;
  readonly slots: {
    readonly setup?: JSX.Element;
    readonly feedback?: JSX.Element;
  };
}): JSX.Element {
  return (
    <MatchBoard
      match={props.match}
      hand={props.screen.hand}
      setup={props.screen.setup}
      preparation={props.slots.setup}
      feedback={props.slots.feedback}
      onBoardLine={props.screen.boardLine[1]}
      onSimulation={props.screen.simulated[1]}
      arrival={props.screen.arrival()}
    />
  );
}

function MatchmakingScreens(
  props: MatchmakingScreenViewProps & {
    readonly navigation: ReturnType<typeof useMatchNavigation>;
  }
): JSX.Element {
  return (
    <>
      <ModeScreens
        navigation={props.navigation}
        setup={() => <MatchmakingSetupView match={props} />}
        play={() => <MatchmakingPlayView match={props} />}
      />
      <MatchmakingConfirmView match={props} />
    </>
  );
}

function useMatchReview(data: ScreenProps['data']) {
  const visit = useModeVisit();
  return () => {
    const game = data.current();
    if (
      !game ||
      !isFinished(game.outcome) ||
      multiplayerSideOf(game, data.myId()) === null
    )
      return undefined;
    return () => visit.review(game.id);
  };
}

function useMatchContent(props: ScreenProps) {
  const { data, controls } = props;
  const sync = useSyncEngine();
  const screen = useMultiplayerScreen(props);
  const rules = useTurnGames();
  const boardPending = () => {
    const game = data.game();
    if (!game) return false;
    return (
      (rules.turnsForPosition(game.fen)?.hands !== undefined &&
        screen.hand.isLoading()) ||
      (rules.forPosition(game.fen).setup !== undefined &&
        screen.setup.isLoading())
    );
  };
  const commands = useMultiplayerGameCommands(
    controls,
    props.view,
    screen.confirm.open
  );
  const navigation = useMatchNavigation(props, screen);

  const review = useMatchReview(data);
  const searchExtras = useMatchmakingSearchExtras({
    active: () => screen.stage() === 'searching',
    gameId: () => screen.search()?.gameId ?? null,
    rawTimeControl: () => data.search()?.time_control,
    searchId: () => data.search()?.search_id ?? null,
    own: () => sync.status().online && screen.search()?.watching !== true,
    searchAt: (timeControl) =>
      controls.searchAt(timeControl, stakesOf(data.search() ?? {})),
  });
  return {
    sync,
    screen,
    commands,
    navigation,
    review,
    boardPending,
    searchExtras,
  };
}

function useDevicePending(stage: () => string): () => boolean {
  const session = useSpaceSessionStatus();
  const hasRoom = useHasSpaceRoomSession();
  const synced = useSpaceRoomStatusField('isSynced');
  return () =>
    session?.checking === true ||
    session?.readOnly === true ||
    (hasRoom && stage() === 'idle' && !synced());
}

function MultiplayerCommandDenial(props: {
  readonly controls: ScreenProps['controls'];
}): JSX.Element {
  return (
    <Show when={props.controls.denial()}>
      {(decision) => (
        <DenialModal
          decision={decision()}
          visible={true}
          onDismiss={props.controls.clearDenial}
          testId="multiplayer-command-denial"
        />
      )}
    </Show>
  );
}

function MultiplayerContent(props: ScreenProps): JSX.Element {
  const { data, controls } = props;
  const content = useMatchContent(props);
  const { sync, screen } = content;
  const devicePending = useDevicePending(screen.stage);
  return (
    <>
      <Show when={data.game()}>
        {(game) => <LowOnTimeWarning game={game()} myId={data.myId()} />}
      </Show>
      {content.searchExtras.watcher()}
      <MatchmakingScreens
        navigation={content.navigation}
        title={props.title}
        goal={screen.goal()}
        stage={screen.stage()}
        onLeave={props.onLeave}
        denial={screen.denial()}
        error={controls.error()}
        online={sync.status().online}
        devicePending={devicePending()}
        find={screen.finding.find()}
        onChooseTimeControl={(timeControl) => {
          controls.clearError();
          screen.finding.choose(timeControl);
        }}
        onChooseStakes={(stakes) => {
          controls.clearError();
          screen.finding.chooseStakes(stakes);
        }}
        onFind={(choice) =>
          controls.begin(choice, stakesOf(screen.finding.find()))
        }
        returnTo={controls.returnInstead() ?? undefined}
        onReturn={screen.returnToGame}
        onReview={content.review()}
        search={screen.search()}
        onStop={content.navigation.stop}
        you={searchYou(data.myId)}
        searchBoard={content.searchExtras.board()}
        searchStats={content.searchExtras.stats()}
        waitingHelp={content.searchExtras.help()}
        waitingCrowd={content.searchExtras.crowd()}
        ratings={screen.ratings()}
        game={screen.game()}
        commands={content.commands}
        confirming={screen.confirm.confirming()}
        manyPlayers={screen.confirm.manyPlayers()}
        onConfirm={screen.confirm.run}
        onCloseConfirm={screen.confirm.close}
        boardPending={content.boardPending()}
        setup={setupSlots(data, screen.setup, controls)}
        board={(slots) => (
          <MatchBoardSlot match={props} screen={screen} slots={slots} />
        )}
        status={
          <MatchStatus
            data={data}
            boardLine={screen.boardLine[0]()}
            opponent={screen.game()?.opponent ?? 'here'}
          />
        }
        result={content.navigation.exiting() ? undefined : screen.result()}
      />
      <MultiplayerCommandDenial controls={controls} />
    </>
  );
}

export default function MultiplayerScreen(props: {
  gameId: string;
  onBack: () => void;
  onBackFromBoard: (personal: boolean) => void;
  title: string;
}): JSX.Element {
  const optimistic = createOptimisticMatchmaking();
  const data = useMultiplayerData(() => props.gameId, optimistic);
  const controls = useMultiplayerControls(data, optimistic);
  const view = useOwnBoard(data.game);
  useMatchedGameReady(() => {
    const gameId = data.stored()?.id ?? null;
    return {
      seeking: data.seeksForSpace(),
      waiting: data.search()?.standing === 'waiting',
      matched: data.search()?.standing === 'matched',
      settled: !data.scopeLoading() && !data.loading(),
      gameId,
      playable: gameId !== null && data.game()?.id === gameId,
    };
  });
  return (
    <MultiplayerContent
      title={props.title}
      data={data}
      controls={controls}
      view={view}
      onLeave={props.onBack}
      onBackFromBoard={props.onBackFromBoard}
    />
  );
}
