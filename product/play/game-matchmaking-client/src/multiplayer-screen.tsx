import type { Decision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { GameArrival } from '@platform/turn-game-shared/game-presentation';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { useServerNeed } from '@product/app-env-client/server-need';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { isFinished } from '@product/game-matchmaking-shared/game-state';
import {
  type PlayStakes,
  stakesOf,
} from '@product/game-matchmaking-shared/match-choice';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { DenialModal } from '@product/permissions-client/denial-modal';
import { useDenialView } from '@product/permissions-client/denial-surface';
import { useDecisionRead } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { UserProfileAvatar } from '@product/profile-client/user-profile-avatar';
import { UserUsername } from '@product/profile-client/user-username';
import { ModeScreens } from '@product/spaces-client/mode-screens';
import { usePlayerSafety } from '@product/spaces-client/player-safety';
import { useHasSpaceRoomSession } from '@product/spaces-client/space-room-context';
import { useModeVisit } from '@product/spaces-client/use-mode-visit';
import { useSpacePermissionScope } from '@product/spaces-client/use-space-can';
import { useSpaceRoomStatusField } from '@product/spaces-client/use-space-room-selector';
import {
  useGameGoal,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { PlayerReactions } from './match-reactions';
import {
  MatchmakingConfirmView,
  MatchmakingPlayView,
  type MatchmakingScreenViewProps,
  MatchmakingSetupView,
} from './matchmaking-screen-view';
import { MultiplayerBoard, MultiplayerGameStatus } from './multiplayer-board';
import { multiplayerResultShown } from './multiplayer-outcome';
import {
  MultiplayerSetupActions,
  MultiplayerSetupBoard,
  SetupStatusLine,
} from './multiplayer-private-setup';
import { useMultiplayerRatings } from './multiplayer-ratings';
import { useMatchmakingSearchExtras } from './multiplayer-search-board';
import type { MultiplayerSearchYou } from './multiplayer-waiting';
import { createOptimisticMatchmaking } from './optimistic-matchmaking';
import { useReturnInsteadOfSeeking } from './return-to-game-offer';
import { useGameDeadline } from './use-game-deadline';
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
import { useBoardReadiness } from './use-matched-game-ready';
import { useMatchedGamesLeft } from './use-matched-games-left';
import { useMultiplayerControls } from './use-multiplayer-controls';
import { useMultiplayerData } from './use-multiplayer-data';
import {
  useMultiplayerGameCommands,
  useMultiplayerGameView,
} from './use-multiplayer-game-view';
import {
  useMultiplayerHand,
  useMultiplayerPrivateSetup,
} from './use-multiplayer-private-data';
import { useMultiplayerSearch } from './use-multiplayer-search';
import {
  useMultiplayerConfirm,
  useMultiplayerFind,
  useMultiplayerStage,
} from './use-multiplayer-stage';
import type { OwnBoard } from './use-own-board';
import { useOwnBoard } from './use-own-board';
import { useReportOpponent } from './use-report-opponent';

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
  const { scope, presence } = useSpacePermissionScope(
    () => data.spaceId() ?? ''
  );
  const watch = useDecisionRead(PERMISSION.gameMultiplayerWatch, scope);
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
    readonly slots: Parameters<MatchmakingScreenViewProps['board']>[0];
    readonly hand: ReturnType<typeof useMultiplayerHand>;
    readonly setup: ReturnType<typeof useMultiplayerPrivateSetup>;
    readonly onBoardLine: (line: string | null) => void;
    readonly onSimulation: (report: SimulationReport) => void;
    readonly arrival: GameArrival | null;
  }
): JSX.Element {
  const sync = useSyncEngine();
  const safety = usePlayerSafety();
  return (
    <Show when={props.match.data.game()}>
      {(game) => (
        <MultiplayerBoard
          onSafety={safety()}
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
          preparation={props.slots.setup}
          feedback={props.slots.feedback}
          reviewing={props.slots.reviewing}
          onBoardLine={props.onBoardLine}
          onSimulation={props.onSimulation}
          onMove={props.match.controls.play}
        />
      )}
    </Show>
  );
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
    gamesLeft: useMatchedGamesLeft(props.controls.matchedGamesLeft),
    game: gameView,
    boardLine: createSignal<string | null>(null),
    simulated,
  };
}

function MatchStatus(
  props: Pick<ScreenProps, 'data'> & {
    readonly screen: ReturnType<typeof useMultiplayerScreen>;
  }
): JSX.Element {
  return (
    <Show when={props.data.game()}>
      {(game) => (
        <MultiplayerGameStatus
          game={game()}
          myId={props.data.myId()}
          boardLine={props.screen.boardLine[0]()}
          opponent={props.screen.game()?.opponent ?? 'here'}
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
    get watching() {
      return setup.side() === null;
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
  readonly slots: Parameters<MatchmakingScreenViewProps['board']>[0];
}): JSX.Element {
  return (
    <MatchBoard
      match={props.match}
      hand={props.screen.hand}
      setup={props.screen.setup}
      slots={props.slots}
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

function askingFor(
  controls: ScreenProps['controls'],
  finding: ReturnType<typeof useMultiplayerFind>
) {
  return {
    chooseTimeControl: (timeControl: string) => {
      controls.clearError();
      finding.choose(timeControl);
    },
    chooseStakes: (stakes: PlayStakes) => {
      controls.clearError();
      finding.chooseStakes(stakes);
    },
    find: (choice: string | undefined) =>
      controls.begin(choice, stakesOf(finding.find())),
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
        (screen.hand.isLoading() ||
          (game.outcome === 'ongoing' &&
            multiplayerSideOf(game, data.myId()) !== null &&
            screen.hand.hand() === null))) ||
      (rules.forPosition(game.fen).setup !== undefined &&
        screen.setup.isLoading())
    );
  };
  const commands = useMultiplayerGameCommands(
    controls,
    props.view,
    screen.confirm.open,
    useReportOpponent(() => data.game()?.id)
  );
  const navigation = useMatchNavigation(props, screen);

  const review = useMatchReview(data);
  const searchExtras = useMatchmakingSearchExtras({
    active: () => screen.stage() === 'searching',
    gameId: () => screen.search()?.gameId ?? null,
    rawTimeControl: () => data.search()?.time_control,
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
    asking: askingFor(controls, screen.finding),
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
  useBoardReadiness(data, content.boardPending);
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
        onCancelSearch={content.navigation.back}
        denial={screen.denial()}
        error={controls.error()}
        online={sync.status().online}
        devicePending={devicePending()}
        find={screen.finding.find()}
        onChooseTimeControl={content.asking.chooseTimeControl}
        onChooseStakes={content.asking.chooseStakes}
        onFind={content.asking.find}
        returnTo={controls.returnInstead() ?? undefined}
        onReturn={screen.returnToGame}
        onReview={content.review()}
        gamesLeft={screen.gamesLeft()}
        search={screen.search()}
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
        reactions={<PlayerReactions data={data} />}
        status={<MatchStatus data={data} screen={screen} />}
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
  useServerNeed('multiplayer');
  const optimistic = createOptimisticMatchmaking();
  const data = useMultiplayerData(() => props.gameId, optimistic);
  const controls = useMultiplayerControls(data, optimistic);
  const view = useOwnBoard(data.game);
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

function searchYou(profileId: () => string): MultiplayerSearchYou {
  return {
    avatar: <UserProfileAvatar profileId={profileId()} purpose="player" />,
    name: <UserUsername profileId={profileId()} withAt={false} />,
  };
}
