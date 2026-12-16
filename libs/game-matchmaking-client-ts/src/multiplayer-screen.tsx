import { isFinished } from '@libs/game-matchmaking-shared-ts/game-state';
import { multiplayerSideOf } from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import { useUnlock } from '@libs/permissions-client-ts/unlock';
import { useDecisionRead } from '@libs/permissions-client-ts/use-can';
import type { MatchedGamesLeft } from '@libs/permissions-shared-ts/matched-game-allowance';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { usePlayNavigation } from '@libs/spaces-client-ts/game-stage-back';
import { useSpacePresence } from '@libs/spaces-client-ts/public-use-space-presence';
import { useModeVisit } from '@libs/spaces-client-ts/use-mode-visit';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useGameGoal } from '@pkgs/turn-game-client-ts/turn-games-context';

import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { MatchedGamesLeftView } from './matchmaking-home-view';
import { multiplayerResultShown } from './multiplayer-outcome';
import { useMultiplayerRatings } from './multiplayer-ratings';
import {
  LowOnTimeWarning,
  MatchBoard,
  MatchmakingScreens,
  MatchStatus,
  type MultiplayerScreenProps,
  setupSlots,
} from './multiplayer-screen-slots';
import { searchYou } from './multiplayer-search-you';
import { createOptimisticMatchmaking } from './optimistic-matchmaking';
import { useReturnInsteadOfSeeking } from './return-to-game-offer';
import { useDeadlineSettle } from './use-deadline-settle';
import { useMatchedCompanion } from './use-matched-companion';
import { type SimulationReport, useMatchedCues } from './use-matched-cues';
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
  useMenuSearch,
  useMultiplayerConfirm,
  useMultiplayerFind,
  useMultiplayerStage,
} from './use-multiplayer-stage';
import { useOwnBoard } from './use-own-board';

type ScreenProps = MultiplayerScreenProps;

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
  const gameView = useMultiplayerGameView(props.data, props.view);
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
    confirm: useMultiplayerConfirm(
      props.data,
      props.controls,
      () => gameView()?.leave ?? null
    ),
    search: useMultiplayerSearch(props.data.search, props.data.ratings),
    ratings: useMultiplayerRatings(props.data.gameId, props.data.ratings),
    hand: useMultiplayerHand(props.data.game, props.data.myId),
    setup: useMultiplayerPrivateSetup(props.data.game, props.data.myId),
    finding: useMultiplayerFind(props.data),
    returnToGame: useReturnInsteadOfSeeking(props.controls.returnInstead),
    gamesLeft: useGamesLeft(props.controls.matchedGamesLeft),
    game: gameView,
    boardLine: createSignal<string | null>(null),
    simulated,
  };
}

function searchingHere(data: ScreenProps['data']): boolean {
  return (
    data.search()?.standing === 'waiting' &&
    data.game()?.outcome !== 'ongoing' &&
    data.seeksForSpace()
  );
}

function matchLoading(data: ScreenProps['data']) {
  return data.game()?.outcome === 'ongoing' && data.participant()
    ? ({ phase: 'locked' } as const)
    : ({ phase: 'setup' } as const);
}

function useMatchNavigation(
  props: ScreenProps,
  screen: ReturnType<typeof useMultiplayerScreen>
) {
  const { data, controls } = props;
  return usePlayNavigation(
    () => {
      const game = data.game();
      if (!game && data.stored()?.outcome === 'ongoing')
        return { phase: 'locked' };
      if (searchingHere(data))
        return { phase: 'searching', stop: controls.stop };
      if (!multiplayerPlaying(screen.stage())) return matchLoading(data);
      if (!game || !data.participant())
        return { phase: 'watching', leave: () => props.onBackFromBoard(true) };
      if (game.outcome !== 'ongoing') return { phase: 'finished', id: game.id };
      const action = screen.game()?.leave;
      if (!action) return { phase: 'locked' };
      return {
        phase: 'playing',
        id: game.id,
        action,
        draw: screen.confirm.manyPlayers(),
        submit: async () => {
          if (data.rawGame()?.id !== game.id) return false;
          if (action === 'abort') await controls.abort();
          else await controls.resign();
          return true;
        },
      };
    },
    { menu: props.onLeave }
  );
}

function MatchBoardSlot(props: {
  readonly match: ScreenProps;
  readonly screen: ReturnType<typeof useMultiplayerScreen>;
  readonly suggested?: string | null | undefined;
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
      suggested={props.suggested}
    />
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
  const commands = useMultiplayerGameCommands(
    controls,
    props.view,
    screen.confirm.open
  );
  const navigation = useMatchNavigation(props, screen);
  const visit = useModeVisit();
  return {
    sync,
    screen,
    launching: useMenuSearch(props, screen),
    commands,
    navigation,
    visit,
    review: useMatchReview(data),
    companion: useMatchedCompanion(data, props.view),
  };
}

function useMatchSearchActions(
  props: ScreenProps,
  screen: ReturnType<typeof useMultiplayerScreen>,
  visit: ReturnType<typeof useModeVisit>
) {
  return {
    onChooseTimeControl: (
      timeControl: Parameters<typeof screen.finding.choose>[0]
    ) => {
      props.controls.clearError();
      screen.finding.choose(timeControl);
    },
    onFind: (choice: Parameters<typeof props.controls.begin>[0]) => {
      visit.showSetup();
      return props.controls.begin(choice);
    },
  };
}

function MultiplayerContent(props: ScreenProps): JSX.Element {
  const { data, controls } = props;
  const content = useMatchContent(props);
  const { screen, launching, navigation, visit } = content;
  const actions = useMatchSearchActions(props, screen, visit);
  return (
    <>
      <Show when={data.game()}>
        {(game) => <LowOnTimeWarning game={game()} myId={data.myId()} />}
      </Show>
      <MatchmakingScreens
        navigation={navigation}
        title={props.title}
        goal={screen.goal()}
        stage={
          launching() && screen.stage() === 'idle' ? 'loading' : screen.stage()
        }
        onLeave={props.onLeave}
        denial={screen.denial()}
        commandDenial={screen.commandDenial()}
        error={controls.error()}
        online={content.sync.status().online}
        find={screen.finding.find()}
        onChooseTimeControl={actions.onChooseTimeControl}
        onFind={actions.onFind}
        returnTo={controls.returnInstead() ?? undefined}
        onReturn={screen.returnToGame}
        onReview={content.review()}
        gamesLeft={screen.gamesLeft()}
        search={screen.search()}
        onStop={navigation.stop}
        you={searchYou(data.myId)}
        ratings={screen.ratings()}
        game={screen.game()}
        commands={content.commands}
        confirming={screen.confirm.confirming()}
        manyPlayers={screen.confirm.manyPlayers()}
        onConfirm={screen.confirm.run}
        onCloseConfirm={screen.confirm.close}
        setup={setupSlots(data, screen.setup, controls)}
        board={(slots) => (
          <MatchBoardSlot
            match={props}
            screen={screen}
            suggested={content.companion.pointed(props.view.shownPly())}
            slots={slots}
          />
        )}
        status={<MatchStatus data={data} boardLine={screen.boardLine[0]()} />}
        result={navigation.exiting() ? undefined : screen.result()}
        companionReview={content.companion.review()}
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
