import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzle-feed';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Attempt } from '@product/game-companion-client/review';
import { PUZZLE_REPLY_WINDOW_MS } from '@product/game-puzzle-shared/opponent-stage';
import { PuzzleChallengeIntro } from '@product/game-ui-client/game-activity';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';
import { usePuzzleModeLabel } from '@product/spaces-client/mode-screens';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createSignal, dynamicComponent, Show, untrack } from 'solid-js';
import type {
  PuzzleChallengeEntry,
  PuzzleChallengeMode,
  PuzzleChallengeResult,
  RunMode,
} from './puzzle-challenge';
import { PuzzleChallengeHistory } from './puzzle-challenge-history';
import { PuzzleChallengeSetup } from './puzzle-challenge-review';
import { PuzzleClockLabel } from './puzzle-clock-label';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { PuzzleSprintResults, PuzzleSprintRules } from './puzzle-sprint';
import { PuzzleStatusHeader } from './puzzle-status-header';
import { PuzzleSurvivalResults, PuzzleSurvivalRules } from './puzzle-survival';
import {
  usePuzzleChallenge,
  usePuzzleChallengeBest,
} from './use-puzzle-challenge';
import { usePuzzleChallengeBank } from './use-puzzle-challenge-bank';
import { usePuzzleChallengeHistory } from './use-puzzle-challenge-history';
import { usePuzzleOpponentMoveStage } from './use-puzzle-opponent-move-stage';

function PuzzleChallengeBoard(props: {
  puzzle: PuzzleChallengeEntry;
  move: (puzzle: PuzzleChallengeEntry, action: string) => void;
}): JSX.Element {
  const { client } = usePuzzleGame();
  const Board = dynamicComponent(() => client.Board);
  const staged = usePuzzleOpponentMoveStage(() => ({
    puzzleId: props.puzzle.id,
    startPosition: props.puzzle.start,
    moves: props.puzzle.line.join(' '),
    displayPosition: props.puzzle.position,
    solveIdx: props.puzzle.idx,
    furthestSolveIdx: props.puzzle.idx,
    status: 'solving',
  }));
  return (
    <Board
      mode="play"
      testId="puzzle-challenge-board"
      position={staged().boardPosition ?? props.puzzle.position}
      orientation={props.puzzle.solverSide}
      interactive={!staged().opponentAnimating}
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      syncKey={0}
      progression="turn"
      replyWindowMs={PUZZLE_REPLY_WINDOW_MS}
      marks={{ wrong: null, hint: null, solution: null }}
      suggestions={[]}
      lastAction={props.puzzle.line[props.puzzle.idx - 1] ?? null}
      onAction={(action) => {
        if (!staged().opponentAnimating) props.move(props.puzzle, action);
      }}
    />
  );
}

function PuzzleChallengeStatus(props: {
  run: ReturnType<typeof usePuzzleChallenge>;
  total: number;
}): JSX.Element {
  const { t } = useLingui();
  if (props.run.mode === 'retry')
    return (
      <Narrative purpose="guidance">
        <Trans>Retry · Your streak stays the same</Trans>
      </Narrative>
    );
  if (props.run.mode === 'survival')
    return (
      <Narrative purpose="guidance" update="event">
        <Trans>
          Streak {props.run.solved()} · Puzzle {props.run.number()} of{' '}
          {props.total}
        </Trans>
      </Narrative>
    );
  const feedback = () => {
    const last = props.run.previous();
    if (last === 'wrong') return t`Wrong move`;
    if (last === 'solved') return t`Solved`;
    if (last === 'skipped') return t`Skipped`;
    return last === 'invalid' ? t`Puzzle unavailable` : t`Unrated`;
  };
  return (
    <Narrative purpose="guidance" update="event">
      <Trans>
        {feedback()} · Puzzle {props.run.number()} of {props.total} ·{' '}
        {props.run.solved()} solved
      </Trans>
    </Narrative>
  );
}

function PuzzleChallengeControls(props: {
  run: ReturnType<typeof usePuzzleChallenge>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="actions">
      <Show when={props.run.mode === 'sprint' || props.run.mode === 'practice'}>
        <Action
          scope="turn"
          purpose="alternative"
          label={t`Skip puzzle`}
          run={props.run.skip}
        />
      </Show>
      <Action
        scope="turn"
        purpose="support"
        label={
          {
            sprint: t`End sprint`,
            retry: t`End retry`,
            survival: t`End streak`,
            practice: t`End practice`,
          }[props.run.mode]
        }
        run={props.run.end}
      />
    </Section>
  );
}

function RunTitle(props: { mode: RunMode }) {
  const label = usePuzzleModeLabel();
  return (
    <>
      {props.mode === 'practice' ? (
        <Trans>Untimed practice</Trans>
      ) : (
        label(props.mode === 'retry' ? 'survival' : props.mode)
      )}
    </>
  );
}

function PuzzleChallengePlay(props: {
  route: 'puzzle-sprint' | 'puzzle-survival';
  mode: RunMode;
  recordStreak?: (solved: number) => void;
  puzzles: readonly PuzzleChallengeEntry[];
  finish: (result: PuzzleChallengeResult) => void;
}): JSX.Element {
  const presentation = useGamePresentation();
  const run = untrack(() =>
    usePuzzleChallenge(
      props.mode,
      props.puzzles,
      props.finish,
      props.recordStreak
    )
  );
  const { game, client } = usePuzzleGame();
  const first = puzzleLineLayout(game.puzzles).start;
  return (
    <Show when={run.current()}>
      {(puzzle) => (
        <Attempt
          route={props.route}
          supportsMoveBrowsing={client.supportsMoveBrowsing === true}
          task="attempt"
          title={<RunTitle mode={run.mode} />}
          testId="puzzle-challenge-frame"
          context={
            <PuzzleStatusHeader
              kind="started"
              solverSide={presentation(puzzle().position).sideLabel(
                puzzle().solverSide
              )}
              correct={puzzle().idx > first}
              trailing={<PuzzleClockLabel elapsedMs={run.remaining()} />}
            />
          }
          status={
            <PuzzleChallengeStatus run={run} total={props.puzzles.length} />
          }
          board={() => (
            <Show when={puzzle().id} keyed>
              {(id) => (
                <PuzzleChallengeBoard
                  puzzle={puzzle()}
                  move={(shown, action) => {
                    if (shown.id === id) run.move(shown, action);
                  }}
                />
              )}
            </Show>
          )}
          actions={<PuzzleChallengeControls run={run} />}
        />
      )}
    </Show>
  );
}

function PuzzleChallengeBest(props: {
  mode: PuzzleChallengeMode;
  scores: ReturnType<typeof usePuzzleChallengeBest>;
}): JSX.Element {
  return (
    <Show
      when={!props.scores.unavailable()}
      fallback={
        <Narrative purpose="guidance">
          <Trans>Device best unavailable. You can still play.</Trans>
        </Narrative>
      }
    >
      <Show when={props.scores.best() > 0}>
        <Narrative purpose="guidance">
          {props.mode === 'survival' ? (
            <Trans>Best streak on this device: {props.scores.best()}</Trans>
          ) : (
            <Trans>Best on this device: {props.scores.best()} solved</Trans>
          )}
        </Narrative>
      </Show>
    </Show>
  );
}

function PuzzleChallengeRules(props: {
  mode: PuzzleChallengeMode;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Details
      purpose="help"
      title={props.mode === 'survival' ? t`Survival rules` : t`Sprint rules`}
      toggleTestId="puzzle-challenge-rules"
    >
      {props.mode === 'survival' ? (
        <PuzzleSurvivalRules />
      ) : (
        <PuzzleSprintRules />
      )}
    </Details>
  );
}

type Run = {
  mode: RunMode;
  puzzles: readonly PuzzleChallengeEntry[];
  scored: boolean;
};

type Report = {
  mode: PuzzleChallengeMode | 'practice';
  summary: PuzzleChallengeResult;
  retry?: PuzzleChallengeResult;
};

function useRuns(owner: string, mode: PuzzleChallengeMode) {
  const { puzzles, isLoading } = usePuzzleChallengeBank(owner);
  const scores = usePuzzleChallengeBest(owner, mode);
  const history = usePuzzleChallengeHistory(owner, mode);
  const [playing, start] = createSignal<Run | null>(null);
  const [result, setResult] = createSignal<Report | null>(null);
  const finish = (summary: PuzzleChallengeResult) => {
    const run = playing();
    if (!run) return;
    if (run.scored) {
      if (run.mode === 'sprint') scores.record(summary.solved);
      history.record(summary);
    }
    if (run.mode === 'retry') {
      setResult((last) => last && { ...last, retry: summary });
    } else {
      setResult({ mode: run.mode, summary });
    }
    start(null);
  };
  return {
    scores,
    runs: history.runs,
    puzzles,
    isLoading,
    playing,
    result,
    finish,
    play: () => start({ mode, puzzles: puzzles(), scored: true }),
    practice: (misses: readonly PuzzleChallengeEntry[]) =>
      start({ mode: 'practice', puzzles: misses, scored: false }),
    retry: (report: Report) =>
      start({
        mode: report.mode === 'survival' ? 'retry' : report.mode,
        puzzles: report.summary.retry,
        scored: false,
      }),
  };
}

function RunResults(props: { report: Report; retry: () => void }) {
  const { mode, summary, retry } = props.report;
  return mode === 'survival' ? (
    <PuzzleSurvivalResults
      result={summary}
      retryResult={retry}
      retry={props.retry}
    />
  ) : (
    <PuzzleSprintResults result={summary} retry={props.retry} />
  );
}

function RunIntro(props: { mode: PuzzleChallengeMode }) {
  const mode = props.mode;
  return (
    <PuzzleChallengeIntro
      mode={mode}
      goal={
        mode === 'survival' ? (
          <Trans>How many can you solve in a row?</Trans>
        ) : (
          <Trans>How many can you solve in a minute?</Trans>
        )
      }
      guidance={
        mode === 'survival' ? (
          <Trans>Take your time. One wrong move ends your streak.</Trans>
        ) : (
          <Trans>Stuck? Skip ahead and keep solving.</Trans>
        )
      }
    />
  );
}

type Runs = ReturnType<typeof useRuns>;

function RunStart(props: {
  mode: PuzzleChallengeMode;
  state: Runs;
  onExit: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const label = () => {
    const last = props.state.result();
    if (props.mode === 'survival')
      return last ? t`New streak` : t`Start survival`;
    return last?.mode === 'sprint' ? t`New sprint` : t`Start 60-second sprint`;
  };
  return (
    <PreparationStep
      task="practice"
      secondary={
        <Action
          scope="item"
          purpose="support"
          label={t`Game menu`}
          run={props.onExit}
        />
      }
    >
      <Show when={props.state.isLoading() || props.state.puzzles().length > 0}>
        <Action
          purpose="primary"
          scope="step"
          task="play"
          label={label()}
          pending={props.state.isLoading()}
          disabled={props.state.isLoading()}
          run={props.state.play}
        />
      </Show>
    </PreparationStep>
  );
}

function RunStock(props: {
  mode: PuzzleChallengeMode;
  state: Runs;
}): JSX.Element {
  const runs = () => props.state.runs();
  return (
    <>
      <PuzzleChallengeBest mode={props.mode} scores={props.state.scores} />
      <Show when={!props.state.isLoading()} fallback={<Loading scope="page" />}>
        <Narrative purpose="guidance">
          <Show
            when={props.state.puzzles().length > 0}
            fallback={
              <Trans>
                Finish a rated puzzle and sync it to this device to start
                practicing.
              </Trans>
            }
          >
            <Trans>Puzzles ready: {props.state.puzzles().length}</Trans>
          </Show>
        </Narrative>
        <Show when={runs() === null || runs()?.length}>
          <PuzzleChallengeHistory
            mode={props.mode}
            runs={runs() ?? null}
            puzzles={props.state.puzzles()}
            practice={props.state.practice}
          />
        </Show>
      </Show>
    </>
  );
}

/** Puzzle Sprint and Puzzle Survival share the run, scoring and review controls. */
export function PuzzleChallenge(props: {
  owner: string;
  mode: PuzzleChallengeMode;
  onExit: () => void;
}): JSX.Element {
  const mode = props.mode;
  const state = useRuns(props.owner, mode);
  const { scores, result } = state;
  return (
    <Show
      when={state.playing()}
      keyed
      fallback={
        <PuzzleChallengeSetup
          mode={mode}
          result={result()?.summary ?? null}
          help={
            <Show when={!result()}>
              <PuzzleChallengeRules mode={mode} />
            </Show>
          }
          report={
            <Show when={result()} keyed>
              {(report) => (
                <RunResults report={report} retry={() => state.retry(report)} />
              )}
            </Show>
          }
          next={<RunStart mode={mode} state={state} onExit={props.onExit} />}
        >
          <Show when={!result()}>
            <RunIntro mode={mode} />
          </Show>
          <RunStock mode={mode} state={state} />
        </PuzzleChallengeSetup>
      }
    >
      {(run) => (
        <PuzzleChallengePlay
          route={mode === 'sprint' ? 'puzzle-sprint' : 'puzzle-survival'}
          mode={run.mode}
          puzzles={run.puzzles}
          finish={state.finish}
          recordStreak={scores.record}
        />
      )}
    </Show>
  );
}
