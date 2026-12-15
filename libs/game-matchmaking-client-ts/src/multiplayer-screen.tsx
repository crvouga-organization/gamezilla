import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { isFinished } from '@libs/game-matchmaking-shared-ts/game-state';
import { SHARED_MATCHMAKING_SCREEN } from '@libs/game-matchmaking-shared-ts/multiplayer-link';
import { multiplayerSideOf } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import { useUnlock } from '@libs/permissions-client-ts/unlock';
import { useDecisionRead } from '@libs/permissions-client-ts/use-can';
import type { MatchedGamesLeft } from '@libs/permissions-shared-ts/matched-game-allowance';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useGameLaunch } from '@libs/spaces-client-ts/game-setup-mode';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { useSpacePresence } from '@libs/spaces-client-ts/public-use-space-presence';
import { useModeVisit } from '@libs/spaces-client-ts/use-mode-visit';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  useGameGoal,
  useTurnGames,
} from '@pkgs/turn-game-client-ts/turn-games-context';
import type { GameArrival } from '@pkgs/turn-game-shared-ts/game-presentation';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Show, untrack } from 'solid-js';
import type { MatchedGamesLeftView } from './matchmaking-home-view';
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
import { searchYou } from './multiplayer-search-you';
import { createOptimisticMatchmaking } from './optimistic-matchmaking';
import { useReturnInsteadOfSeeking } from './return-to-game-offer';
import { useDeadlineSettle } from './use-deadline-settle';
import {
  useClockCountdown,
  useLowOnTime,
  useLowOnTimeWarning,
} from './use-low-on-time';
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
  multiplayerPlaying,
  useMultiplayerConfirm,
  useMultiplayerFind,
  useMultiplayerStage,
} from './use-multiplayer-stage';
import type { OwnBoard } from './use-own-board';
import { useOwnBoard } from './use-own-board';

type ScreenProps = {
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

function useGamesLeft(
  left: () => MatchedGamesLeft | null
): () => MatchedGamesLeftView | undefined {
  const unlock = useUnlock();
  return () => {
    const shown = left();
    if (shown === null) return undefined;
    const label = unlock.label(shown.unlock);
    return {
      left: shown.left,
      action:
        label === undefined
          ? undefined
          : { label, onPress: () => unlock.run(shown.unlock) },
    };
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
  const rules = useTurnGames();
  const settled = (game: MultiplayerGame): boolean => {
    const needsHand = rules.turnsForPosition(game.fen)?.hands !== undefined;
    const needsSetup = rules.forPosition(game.fen).setup !== undefined;
    return (
      (!needsHand || !props.hand.isLoading()) &&
      (!needsSetup || !props.setup.isLoading())
    );
  };
  return (
    <Show when={props.match.data.game()}>
      {(game) => (
        <Show when={settled(game())} fallback={<Loading scope="page" />}>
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
        </Show>
      )}
    </Show>
  );
}

function useMultiplayerScreen(props: ScreenProps) {
  const sync = useSyncEngine();
  useDeadlineSettle({
    game: props.data.current,
    stored: props.data.stored,
    online: () => sync.status().online,
    settle: props.controls.settle,
    refresh: sync.refreshQueries,
  });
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
  const simulated = createSignal<SimulationReport | null>(null);
  const arrival = useMatchedCues({
    game: props.data.game,
    myId: props.data.myId,
    view: props.view,
    simulation: simulated[0],
  });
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
    commandDenial: useDenial(
      props.controls.denial,
      'multiplayer-command-denial'
    ),
    confirm: useMultiplayerConfirm(props.data, props.controls),
    search: useMultiplayerSearch(props.data.search, props.data.ratings),
    ratings: useMultiplayerRatings(props.data.gameId, props.data.ratings),
    hand: useMultiplayerHand(props.data.game, props.data.myId),
    setup: useMultiplayerPrivateSetup(props.data.game, props.data.myId),
    finding: useMultiplayerFind(props.data),
    returnToGame: useReturnInsteadOfSeeking(props.controls.returnInstead),
    gamesLeft: useGamesLeft(props.controls.matchedGamesLeft),
    game: useMultiplayerGameView(props.data, props.view),
    boardLine: createSignal<string | null>(null),
    simulated,
  };
}

function MatchStatus(
  props: Pick<ScreenProps, 'data'> & { readonly boardLine: string | null }
): JSX.Element {
  return (
    <Show when={props.data.game()}>
      {(game) => (
        <MultiplayerGameStatus
          game={game()}
          myId={props.data.myId()}
          boardLine={props.boardLine}
        />
      )}
    </Show>
  );
}

function searchingHere(data: ScreenProps['data']): boolean {
  return (
    data.search()?.standing === 'waiting' &&
    data.game()?.outcome !== 'ongoing' &&
    data.seeksForSpace()
  );
}

function useLeavePlay(
  props: ScreenProps,
  screen: ReturnType<typeof useMultiplayerScreen>
): () => void {
  const visit = useModeVisit();
  return () => {
    const game = props.data.game();
    if (game === null) {
      if (!searchingHere(props.data)) return props.onLeave();
      void props.controls.stop().catch(() => undefined);
      return;
    }
    if (game.outcome !== 'ongoing') {
      if (!props.data.participant()) return props.onBackFromBoard(true);
      return visit.dismiss(game.id);
    }
    const leave = screen.game()?.leave ?? null;
    if (leave !== null) return screen.confirm.open(leave, true);
    props.onBackFromBoard(!props.data.participant());
  };
}

function setupSlots(
  data: ScreenProps['data'],
  setup: ReturnType<typeof useMultiplayerPrivateSetup>,
  controls: ScreenProps['controls']
): MatchmakingScreenViewProps['setup'] {
  return {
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
  props: MatchmakingScreenViewProps & { readonly leavePlay: () => void }
): JSX.Element {
  return (
    <>
      <ModeScreens
        playing={multiplayerPlaying(props.stage)}
        setup={() => <MatchmakingSetupView match={props} />}
        play={() => <MatchmakingPlayView match={props} />}
        leavePlay={props.leavePlay}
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

function useMenuSearch(
  props: ScreenProps,
  screen: ReturnType<typeof useMultiplayerScreen>
) {
  const device = useSpaceSessionStatus();
  const sync = useSyncEngine();
  const [requested, setRequested] = createSignal(
    useGameLaunch(SHARED_MATCHMAKING_SCREEN) === 'play'
  );
  createEffect(
    () => {
      if (!requested() || device?.readOnly || !sync.status().online)
        return 'skip';
      const stage = screen.stage();
      if (stage === 'loading') return 'wait';
      if (
        stage !== 'idle' ||
        !props.data.seeksForSpace() ||
        props.controls.returnInstead()
      )
        return 'skip';
      return props.controls.loading() || !screen.finding.hydrated()
        ? 'wait'
        : 'find';
    },
    (action) => {
      if (action === 'wait' || !untrack(requested)) return;
      setRequested(false);
      if (action !== 'find') return;
      const choice = untrack(screen.finding.find);
      void untrack(() =>
        props.controls.begin(choice.timed ? choice.timeControl : undefined)
      ).catch(() => undefined);
    }
  );
  return requested;
}

function MultiplayerContent(props: ScreenProps): JSX.Element {
  const { data, controls } = props;
  const sync = useSyncEngine();
  const screen = useMultiplayerScreen(props);
  const launching = useMenuSearch(props, screen);
  const commands = useMultiplayerGameCommands(
    controls,
    props.view,
    screen.confirm.open
  );
  const leavePlay = useLeavePlay(props, screen);
  const review = useMatchReview(data);
  return (
    <>
      <Show when={data.game()}>
        {(game) => <LowOnTimeWarning game={game()} myId={data.myId()} />}
      </Show>
      <MatchmakingScreens
        leavePlay={leavePlay}
        title={props.title}
        goal={screen.goal()}
        stage={
          launching() && screen.stage() === 'idle' ? 'loading' : screen.stage()
        }
        onLeave={props.onLeave}
        denial={screen.denial()}
        commandDenial={screen.commandDenial()}
        error={controls.error()}
        online={sync.status().online}
        find={screen.finding.find()}
        onChooseTimeControl={(timeControl) => {
          controls.clearError();
          screen.finding.choose(timeControl);
        }}
        onFind={controls.begin}
        returnTo={controls.returnInstead() ?? undefined}
        onReturn={screen.returnToGame}
        onReview={review()}
        gamesLeft={screen.gamesLeft()}
        search={screen.search()}
        onStop={controls.stop}
        you={searchYou(data.myId)}
        ratings={screen.ratings()}
        game={screen.game()}
        commands={commands}
        confirming={screen.confirm.confirming()}
        leaving={screen.confirm.leaving()}
        manyPlayers={screen.confirm.manyPlayers()}
        onConfirm={screen.confirm.run}
        onCloseConfirm={screen.confirm.close}
        setup={setupSlots(data, screen.setup, controls)}
        board={(slots) => (
          <MatchBoardSlot match={props} screen={screen} slots={slots} />
        )}
        status={<MatchStatus data={data} boardLine={screen.boardLine[0]()} />}
        result={screen.result()}
      />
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
