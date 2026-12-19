import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { PUZZLE_REPLY_WINDOW_MS } from '@libs/game-puzzle-shared-ts/opponent-stage';
import { lineActions } from '@libs/game-puzzle-shared-ts/step';
import { useDeniedView } from '@libs/puzzle-draft-client-ts/use-denied-view';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { DefineBackButton } from '@libs/spaces-client-ts/spaces-nav-context';
import { useModeVisit } from '@libs/spaces-client-ts/use-mode-visit';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { AttemptPosition } from '@pkgs/game-companion-client-ts/review';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import { puzzleLineLayout } from '@pkgs/turn-game-shared-ts/game-puzzles';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  dynamicComponent,
  Show,
  untrack,
} from 'solid-js';
import { DailyPuzzle } from './puzzle-daily-view';
import { PuzzleFeedRefusedChangeNotice } from './puzzle-feed-refused-change-notice';
import { usePuzzleGame } from './puzzle-game-context';
import { usePuzzlePrompt } from './puzzle-prompt';
import {
  observePuzzleBoard,
  PuzzleReadinessProbe,
  type PuzzleReadinessTiming,
  timeNextPuzzle,
  usePuzzleReadinessTiming,
} from './puzzle-readiness-timing';
import { PuzzleRecommendationLegend } from './puzzle-recommendation-legend';
import { PuzzleResultAnnouncement } from './puzzle-result-announcement';
import { PuzzleSetupView } from './puzzle-setup-view';
import type { SprintMode } from './puzzle-sprint';
import { PuzzleSprint } from './puzzle-sprint-view';
import { PuzzleStageScreenView } from './puzzle-stage-screen-view';
import { PuzzleSurvival } from './puzzle-survival';
import { PuzzleTestLoadingStatus } from './puzzle-test-loading-status';
import { PuzzleTestProbes } from './puzzle-test-probes';
import { usePuzzleAllowance } from './use-puzzle-allowance';
import { usePuzzleFeedSettings } from './use-puzzle-feed-settings';
import { usePuzzleLine } from './use-puzzle-line';
import {
  type PuzzlePlayScreenModel,
  usePuzzlePlayScreenState,
} from './use-puzzle-play-screen-state';
import type { PuzzlePlayerChromeModel } from './use-puzzle-player-state';
import { usePuzzlePlayerState } from './use-puzzle-player-state';
import { PuzzleResultFeedback, usePuzzleResult } from './use-puzzle-result';
import { usePuzzleShare } from './use-puzzle-share';

function PuzzlePlayerBoardSlot(props: {
  available: boolean;
  p: PuzzlePlayerChromeModel;
  line: ReturnType<typeof usePuzzleLine>;
  timing: PuzzleReadinessTiming | undefined;
}): JSX.Element {
  const { client } = usePuzzleGame();
  const Board = dynamicComponent(() => client.Board);
  const p = props.p;
  const browse = () =>
    client.supportsMoveBrowsing &&
    !p.isSpectator() &&
    (p.status() !== 'solving' || !p.atFrontier())
      ? props.line().nav.onNavigate
      : undefined;
  observePuzzleBoard(props.timing, () => ({
    id:
      props.available && p.status() !== 'loading' && p.boardPosition()
        ? p.puzzleId()
        : null,
    interactive: p.attempt.interactive(),
  }));
  return (
    <AttemptPosition known={(p.boardPosition()?.length ?? 0) > 0}>
      <Board
        mode="play"
        onBrowse={browse()}
        testId="chess-puzzle-board"
        position={p.boardPosition() ?? ''}
        orientation={p.orientation()}
        interactive={
          p.status() === 'solving' && p.atFrontier() && !p.opponentAnimating()
        }
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
        syncKey={p.layoutKey() + p.recommendBump()}
        progression="turn"
        replyWindowMs={PUZZLE_REPLY_WINDOW_MS}
        marks={p.marks()}
        suggestions={p.suggestions()}
        lastAction={
          p.atFrontier()
            ? (lineActions(p.attempt.line())[p.attempt.solveIdx() - 1] ?? null)
            : null
        }
        onAction={(action: string) =>
          p.isSpectator() ? p.onRecommendAction(action) : p.onMove(action)
        }
      />
    </AttemptPosition>
  );
}

function boardSlotFor(
  p: PuzzlePlayerChromeModel,
  timing: PuzzleReadinessTiming | undefined,
  line: ReturnType<typeof usePuzzleLine>
) {
  return (available: Accessor<boolean>): JSX.Element => (
    <PuzzlePlayerBoardSlot
      line={line}
      available={available()}
      p={p}
      timing={timing}
    />
  );
}

function PuzzleCompanion(props: { p: PuzzlePlayerChromeModel }): JSX.Element {
  const { client } = usePuzzleGame();
  return (
    <>
      <PuzzleTestProbes attempt={props.p.attempt} />
      <PuzzleResultAnnouncement attempt={props.p.attempt} />
      <Show when={client.Companion} keyed>
        {(Companion) => <Companion attempt={props.p.attempt} />}
      </Show>
    </>
  );
}

function useSolverSide(p: PuzzlePlayerChromeModel): () => string | null {
  const presentation = useGamePresentation();
  return () => {
    const position = p.boardPosition();
    return position === null || position.length === 0
      ? null
      : presentation(position).sideLabel(p.orientation());
  };
}

function useCorrectSoFar(p: PuzzlePlayerChromeModel): () => boolean {
  const firstSolveIdx = puzzleLineLayout(usePuzzleGame().game.puzzles).start;
  return () => p.status() === 'solving' && p.attempt.solveIdx() > firstSolveIdx;
}

function companionOf(p: PuzzlePlayerChromeModel) {
  return {
    message: p.companion()?.text ?? '',
    mood: p.companion()?.mood,
    contextKey: p.companion()?.positionKey ?? '',
    handles: {
      observation: p.companion()?.kind ?? '',
      purpose: p.companion()?.purpose ?? '',
      puzzleId: p.companion()?.puzzleId ?? '',
    },
  };
}

function PuzzleLegend(props: {
  p: PuzzlePlayerChromeModel;
  myId: string;
}): JSX.Element {
  return (
    <PuzzleRecommendationLegend
      entries={props.p.recommendationEntries}
      myId={props.myId}
      onClearMine={props.p.onClearMyRecommendation}
    />
  );
}

function PuzzleOverlay(props: { p: PuzzlePlayerChromeModel }): JSX.Element {
  return (
    <>
      <PuzzleCompanion p={props.p} />
      <PuzzleResultFeedback model={props.p} />
    </>
  );
}

function PuzzlePlayerChrome(props: {
  model: PuzzlePlayerChromeModel;
  timing: PuzzleReadinessTiming | undefined;
  probe: JSX.Element;
}): JSX.Element {
  const p = props.model;
  const puzzleGame = usePuzzleGame();
  const myId = useMyId();
  const allowance = usePuzzleAllowance();
  const line = usePuzzleLine();
  const result = usePuzzleResult(p);
  const share = usePuzzleShare(() => (p.isSpectator() ? null : p.puzzleId()));
  const correct = useCorrectSoFar(p);
  const prompt = usePuzzlePrompt(p);
  const solverSide = useSolverSide(p);
  const themes = puzzleGame.client.themes;
  return (
    <PuzzleStageScreenView
      supportsMoveBrowsing={puzzleGame.client.supportsMoveBrowsing === true}
      statusKind={p.statusKind()}
      solverSide={solverSide()}
      correct={correct()}
      companion={{ ...companionOf(p), prompt: prompt() }}
      elapsedMs={p.clockElapsedMs()}
      spectator={p.isSpectator()}
      allowanceLabel={allowance.label()}
      ratingChange={result.ratingChange()}
      legend={<PuzzleLegend p={p} myId={myId()} />}
      board={boardSlotFor(p, props.timing, line)}
      line={line()}
      status={p.status()}
      hintStage={p.hintStage()}
      canGoForward={p.canGoForward()}
      onHint={p.onHint}
      onSolution={p.onSolution}
      onRetry={p.onRetry}
      onSkip={p.onSkip}
      onNext={timeNextPuzzle(props.timing, p.puzzleId, p.onNext)}
      themeLabel={themes?.label}
      result={result.model()}
      share={share()}
      probe={props.probe}
      overlay={<PuzzleOverlay p={p} />}
    />
  );
}

type PuzzlePlayerProps = {
  timing: PuzzleReadinessTiming | undefined;
  puzzleId: string;
  playGeneration: number;
  readyGeneration: number;
  startNonce: number;
  onRequestNext: () => void;
  probe: JSX.Element;
};

function PuzzlePlayer(props: PuzzlePlayerProps): JSX.Element {
  const p = usePuzzlePlayerState({
    puzzleId: () => props.puzzleId,
    playGeneration: () => props.playGeneration,
    readyGeneration: () => props.readyGeneration,
    startNonce: () => props.startNonce,
    onRequestNext: props.onRequestNext,
  });
  return (
    <PuzzlePlayerChrome model={p} timing={props.timing} probe={props.probe} />
  );
}

function PuzzleSetup(props: {
  state: PuzzlePlayScreenModel;
  probe: JSX.Element;
}): JSX.Element {
  const owner = useMyId();
  const { game } = usePuzzleGame();
  const [training, setTraining] = createSignal<{
    owner: string;
    mode: SprintMode;
  } | null>(null);
  const eligible = createMemo(() =>
    game.puzzles.source &&
    props.state.pickState() !== 'waiting' &&
    props.state.pendingPuzzle() === null
      ? owner()
      : ''
  );
  const exit = () => {
    setTraining(null);
  };
  createEffect(eligible, exit);
  return (
    <Show
      when={training()?.owner === eligible() && training()}
      keyed
      fallback={
        <PuzzleFeedSetup
          state={props.state}
          probe={props.probe}
          onSprint={
            eligible()
              ? (mode) => setTraining({ owner: eligible(), mode })
              : undefined
          }
        />
      }
    >
      {({ owner, mode }) => (
        <>
          <DefineBackButton onPress={exit} label={t`Puzzles`} />
          {mode === 'survival' ? (
            <PuzzleSurvival owner={owner} onExit={exit} />
          ) : (
            <PuzzleSprint owner={owner} onExit={exit} />
          )}
        </>
      )}
    </Show>
  );
}

function PuzzleFeedSetup(props: {
  onSprint: ((mode: SprintMode) => void) | undefined;
  state: PuzzlePlayScreenModel;
  probe: JSX.Element;
}): JSX.Element {
  const allowance = usePuzzleAllowance();
  const visit = useModeVisit();
  const feed = usePuzzleFeedSettings();
  const { game } = usePuzzleGame();
  const denial = useDeniedView({
    get decision() {
      return props.state.startDenial();
    },
    testId: 'chess-puzzle-limit',
  });
  return (
    <PuzzleSetupView
      stage={props.state.pickState()}
      onSprint={props.onSprint}
      feed={feed()}
      daily={
        game.puzzles.source !== undefined && (
          <DailyPuzzle
            pendingPuzzle={props.state.pendingPuzzle()}
            onStart={(id) => {
              visit.showSetup();
              props.state.startDaily(id);
            }}
          />
        )
      }
      allowanceLabel={allowance.label()}
      denial={denial()}
      onStart={() => {
        visit.showSetup();
        props.state.start();
      }}
      onIncludeAllPuzzles={props.state.includeAllPuzzles}
      notices={<PuzzleFeedRefusedChangeNotice />}
      probe={props.probe}
    />
  );
}

/**
 * The puzzle feed's mode in a space: Setup (what the feed serves, and
 * Start) until a puzzle is placed, then Play (the board, the line and the
 * result). Quick play returns directly to the menu. Configured play
 * returns to setup with an unfinished puzzle available to resume.
 */
export function PuzzlePlayScreen(
  props: { takeStart?: () => boolean } = {}
): JSX.Element {
  const state = usePuzzlePlayScreenState();
  let requested = props.takeStart?.() === true;
  createEffect(
    () =>
      [state.activePuzzleId(), state.attemptSeed(), state.pickState()] as const,
    ([active, seed, stage]) => {
      if (!requested) return;
      if (active !== null || seed > 0) {
        requested = false;
        return;
      }

      if (stage === 'loading' || stage === 'offline' || stage === 'waiting')
        return;
      requested = false;
      if (stage === 'ready') untrack(state.start);
    }
  );
  const timing = usePuzzleReadinessTiming();
  const moveOn = (): void => {
    const from = state.activePuzzleId();
    if (from !== null) timing.moveOn(from);
    state.onRequestNext();
  };
  const probe = (
    <>
      <PuzzleTestLoadingStatus selection={state.testLoadingStatus()} />
      <PuzzleReadinessProbe timing={timing} />
    </>
  );
  return (
    <>
      <ModeScreens
        navigation={state.navigation}
        playBackLabel={
          state.navigation.origin() === 'menu' ? undefined : t`Puzzles`
        }
        setup={() => <PuzzleSetup state={state} probe={probe} />}
        play={() => (
          <PuzzlePlayer
            timing={timing}
            puzzleId={present(state.activePuzzleId(), 'activePuzzleId()')}
            playGeneration={state.attemptSeed()}
            readyGeneration={state.readyGeneration()}
            startNonce={state.startNonce()}
            onRequestNext={moveOn}
            probe={probe}
          />
        )}
      />
    </>
  );
}
