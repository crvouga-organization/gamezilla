import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import { useMyId } from '@product/auth-client/use-current-user';
import { AttemptPosition } from '@product/game-companion-client/review';
import { PUZZLE_REPLY_WINDOW_MS } from '@product/game-puzzle-shared/opponent-stage';
import { lineActions } from '@product/game-puzzle-shared/step';
import { DenialModal } from '@product/permissions-client/denial-modal';
import {
  ModeScreens,
  usePuzzleModeLabel,
} from '@product/spaces-client/mode-screens';
import { DefineBackButton } from '@product/spaces-client/spaces-nav-context';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  dynamicComponent,
  Show,
} from 'solid-js';
import type { PuzzleChallengeMode } from './puzzle-challenge';
import { PuzzleChallenge } from './puzzle-challenge-view';
import { PuzzleFeedDailyView } from './puzzle-feed-daily-view';
import { usePuzzleGame } from './puzzle-feed-game-context';
import type { PuzzleShownRatingChange } from './puzzle-feed-play-screen-model';
import { PuzzleFeedRefusedChangeNotice } from './puzzle-feed-refused-change-notice';
import { PuzzleFeedSetupView } from './puzzle-feed-setup-view';
import { PuzzleFeedStageScreenView } from './puzzle-feed-stage-screen-view';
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
import { PuzzleTestLoadingStatus } from './puzzle-test-loading-status';
import { PuzzleTestProbes } from './puzzle-test-probes';
import { usePuzzleAllowance } from './use-puzzle-allowance';
import {
  type PuzzleFeedPlayScreenModel,
  usePuzzleFeedPlayScreenState,
} from './use-puzzle-feed-play-screen-state';
import type { PuzzleFeedPlayerChromeModel } from './use-puzzle-feed-player-state';
import { usePuzzleFeedPlayerState } from './use-puzzle-feed-player-state';
import { usePuzzleFeedSettings } from './use-puzzle-feed-settings';
import { usePuzzleLine } from './use-puzzle-line';
import { PuzzleResultFeedback, usePuzzleResult } from './use-puzzle-result';
import { usePuzzleResultShare } from './use-puzzle-result-share';

function PuzzleFeedPlayerBoardSlot(props: {
  available: boolean;
  p: PuzzleFeedPlayerChromeModel;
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
        testId="puzzle-feed-board"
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
  p: PuzzleFeedPlayerChromeModel,
  timing: PuzzleReadinessTiming | undefined,
  line: ReturnType<typeof usePuzzleLine>
) {
  return (available: Accessor<boolean>): JSX.Element => (
    <PuzzleFeedPlayerBoardSlot
      line={line}
      available={available()}
      p={p}
      timing={timing}
    />
  );
}

function PuzzleCompanion(props: {
  p: PuzzleFeedPlayerChromeModel;
}): JSX.Element {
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

function useSolverSide(p: PuzzleFeedPlayerChromeModel): () => string | null {
  const presentation = useGamePresentation();
  return () => {
    const position = p.boardPosition();
    return position === null || position.length === 0
      ? null
      : presentation(position).sideLabel(p.orientation());
  };
}

function useCorrectSoFar(p: PuzzleFeedPlayerChromeModel): () => boolean {
  const firstSolveIdx = puzzleLineLayout(usePuzzleGame().game.puzzles).start;
  return () => p.status() === 'solving' && p.attempt.solveIdx() > firstSolveIdx;
}

function nextHintCost(helped: boolean, change: PuzzleShownRatingChange) {
  if (typeof change === 'number')
    return t`The next hint is free: this try is not rated.`;
  if (helped) return t`The next hint may cost another star.`;
  return change === 'unrated'
    ? t`The next hint costs a star.`
    : t`The next hint costs rating and a star.`;
}

function companionOf(
  p: PuzzleFeedPlayerChromeModel,
  change: PuzzleShownRatingChange
) {
  const words = p.companion()?.text ?? '';
  return {
    message:
      p.idea() === null
        ? words
        : `${words} ${nextHintCost(p.attempt.helped(), change)}`,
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
  p: PuzzleFeedPlayerChromeModel;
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

function PuzzleOverlay(props: { p: PuzzleFeedPlayerChromeModel }): JSX.Element {
  return (
    <>
      <PuzzleCompanion p={props.p} />
      <PuzzleResultFeedback model={props.p} />
      <Show when={props.p.hintDenial()}>
        {(decision) => (
          <DenialModal
            decision={decision()}
            visible={true}
            onDismiss={props.p.dismissHintDenial}
            testId="puzzle-hint-limit"
          />
        )}
      </Show>
    </>
  );
}

function PuzzleFeedPlayerChrome(props: {
  model: PuzzleFeedPlayerChromeModel;
  timing: PuzzleReadinessTiming | undefined;
  probe: JSX.Element;
}): JSX.Element {
  const p = props.model;
  const puzzleGame = usePuzzleGame();
  const myId = useMyId();
  const allowance = usePuzzleAllowance();
  const line = usePuzzleLine();
  const result = usePuzzleResult(p);
  const share = usePuzzleResultShare(() =>
    p.isSpectator() ? null : p.puzzleId()
  );
  const correct = useCorrectSoFar(p);
  const prompt = usePuzzlePrompt(p);
  const solverSide = useSolverSide(p);
  const themes = puzzleGame.client.themes;
  return (
    <PuzzleFeedStageScreenView
      supportsMoveBrowsing={puzzleGame.client.supportsMoveBrowsing === true}
      statusKind={p.statusKind()}
      solverSide={solverSide()}
      correct={correct()}
      companion={{ ...companionOf(p, result.ratingChange()), prompt: prompt() }}
      elapsedMs={p.clockElapsedMs()}
      spectator={p.isSpectator()}
      allowanceLabel={allowance.label()}
      ratingChange={result.ratingChange()}
      legend={<PuzzleLegend p={p} myId={myId()} />}
      board={boardSlotFor(p, props.timing, line)}
      line={line()}
      status={p.status()}
      hintStage={p.hintStage()}
      ideaShown={p.idea() !== null}
      helped={p.attempt.helped()}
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

type PuzzleFeedPlayerProps = {
  timing: PuzzleReadinessTiming | undefined;
  puzzleId: string;
  playGeneration: number;
  readyGeneration: number;
  startNonce: number;
  onRequestNext: () => void;
  probe: JSX.Element;
};

function PuzzleFeedPlayer(props: PuzzleFeedPlayerProps): JSX.Element {
  const p = usePuzzleFeedPlayerState({
    puzzleId: () => props.puzzleId,
    playGeneration: () => props.playGeneration,
    readyGeneration: () => props.readyGeneration,
    startNonce: () => props.startNonce,
    onRequestNext: props.onRequestNext,
  });
  return (
    <PuzzleFeedPlayerChrome
      model={p}
      timing={props.timing}
      probe={props.probe}
    />
  );
}

function PuzzleModeSetup(props: {
  state: PuzzleFeedPlayScreenModel;
  probe: JSX.Element;
}): JSX.Element {
  const label = usePuzzleModeLabel();
  const owner = useMyId();
  const [puzzleChallenge, setPuzzleChallenge] = createSignal<{
    owner: string;
    mode: PuzzleChallengeMode;
  } | null>(null);
  const eligible = createMemo(() =>
    props.state.pickState() !== 'waiting' &&
    props.state.pendingPuzzle() === null
      ? owner()
      : ''
  );
  const exit = () => {
    setPuzzleChallenge(null);
  };
  createEffect(eligible, exit);
  return (
    <Show
      when={puzzleChallenge()?.owner === eligible() && puzzleChallenge()}
      keyed
      fallback={
        <PuzzleFeedSetup
          state={props.state}
          probe={props.probe}
          onPuzzleChallenge={
            eligible()
              ? (mode) => setPuzzleChallenge({ owner: eligible(), mode })
              : undefined
          }
        />
      }
    >
      {({ owner, mode }) => (
        <>
          <DefineBackButton onPress={exit} label={label('puzzle-feed')} />
          <PuzzleChallenge mode={mode} owner={owner} onExit={exit} />
        </>
      )}
    </Show>
  );
}

function PuzzleFeedSetup(props: {
  onPuzzleChallenge: ((mode: PuzzleChallengeMode) => void) | undefined;
  state: PuzzleFeedPlayScreenModel;
  probe: JSX.Element;
}): JSX.Element {
  const allowance = usePuzzleAllowance();
  const feed = usePuzzleFeedSettings();
  const { game } = usePuzzleGame();
  return (
    <PuzzleFeedSetupView
      stage={props.state.pickState()}
      onPuzzleChallenge={props.onPuzzleChallenge}
      feed={feed()}
      daily={
        game.puzzles.daily !== undefined && (
          <PuzzleFeedDailyView
            pendingPuzzle={props.state.pendingPuzzle()}
            onStart={props.state.startDaily}
          />
        )
      }
      allowanceLabel={allowance.label()}
      onStart={props.state.start}
      onIncludeAllPuzzles={props.state.includeAllPuzzles}
      notices={<PuzzleFeedRefusedChangeNotice />}
      probe={props.probe}
    />
  );
}

/** Playing one puzzle: the board, the move to find, hints and the result. */
export function PuzzleFeedPlayScreen(): JSX.Element {
  const label = usePuzzleModeLabel();
  const state = usePuzzleFeedPlayScreenState();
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
        playBackLabel={label('puzzle-feed')}
        setup={() => <PuzzleModeSetup state={state} probe={probe} />}
        play={() => (
          <PuzzleFeedPlayer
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
      <Show when={state.startDenial()}>
        {(decision) => (
          <DenialModal
            decision={decision()}
            visible={true}
            onDismiss={state.dismissStartDenial}
            testId="puzzle-feed-limit"
          />
        )}
      </Show>
    </>
  );
}
