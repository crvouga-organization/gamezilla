import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { puzzleLineLayout } from '@platform/turn-game-shared/game-puzzles';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Attempt } from '@product/game-companion-client/review';
import { PUZZLE_REPLY_WINDOW_MS } from '@product/game-puzzle-shared/opponent-stage';
import { formatPuzzleClock } from '@product/game-puzzle-shared/puzzle-clock';
import { PuzzleRunIntro } from '@product/game-ui-client/game-activity';
import { useGamePresentation } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import { createSignal, dynamicComponent, Show, untrack } from 'solid-js';
import { PuzzleClockLabel } from './puzzle-clock-label';
import { usePuzzleGame } from './puzzle-game-context';
import type {
  RunMode,
  SprintMode,
  SprintPuzzle,
  SprintResult,
} from './puzzle-sprint';
import { SprintHistory } from './puzzle-sprint-history';
import { SprintSetup } from './puzzle-sprint-review';
import { PuzzleStatusHeader } from './puzzle-status-header';
import { SurvivalResults, SurvivalRules } from './puzzle-survival';
import { usePuzzleOpponentMoveStage } from './use-puzzle-opponent-move-stage';
import { usePuzzleSprint, useSprintBest } from './use-puzzle-sprint';
import { useSprintBank } from './use-sprint-bank';
import { type SprintRun, useSprintHistory } from './use-sprint-history';

function SprintBoard(props: {
  puzzle: SprintPuzzle;
  move: (puzzle: SprintPuzzle, action: string) => void;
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
      testId="puzzle-sprint-board"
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

function SprintStatus(props: {
  run: ReturnType<typeof usePuzzleSprint>;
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

function SprintControls(props: {
  run: ReturnType<typeof usePuzzleSprint>;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="actions">
      <Show when={props.run.mode === 'timed' || props.run.mode === 'practice'}>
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
            timed: t`End sprint`,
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
  if (props.mode === 'practice') return <Trans>Untimed practice</Trans>;
  return props.mode === 'timed' ? (
    <Trans>Puzzle sprint</Trans>
  ) : (
    <Trans>Puzzle survival</Trans>
  );
}

function SprintPlay(props: {
  route: 'puzzle-sprint' | 'puzzle-survival';
  mode: RunMode;
  recordStreak?: (solved: number) => void;
  puzzles: readonly SprintPuzzle[];
  finish: (result: SprintResult) => void;
}): JSX.Element {
  const presentation = useGamePresentation();
  const run = untrack(() =>
    usePuzzleSprint(props.mode, props.puzzles, props.finish, props.recordStreak)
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
          testId="puzzle-sprint-frame"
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
          status={<SprintStatus run={run} total={props.puzzles.length} />}
          board={() => (
            <Show when={puzzle().id} keyed>
              {(id) => (
                <SprintBoard
                  puzzle={puzzle()}
                  move={(shown, action) => {
                    if (shown.id === id) run.move(shown, action);
                  }}
                />
              )}
            </Show>
          )}
          actions={<SprintControls run={run} />}
        />
      )}
    </Show>
  );
}

function PracticeResults(props: {
  result: SprintResult;
  retry: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const result = props.result;
  return (
    <Section purpose="report">
      <Narrative purpose="result">
        {result.elapsedMs === null
          ? result.completed
            ? t`Practice complete`
            : t`Practice ended early`
          : result.expired
            ? t`Time’s up`
            : result.completed
              ? t`Sprint complete`
              : t`Sprint ended early`}
      </Narrative>
      <Narrative purpose="guidance" update="event">
        <Trans>
          {result.solved} solved · {result.wrong} wrong · {result.skipped}{' '}
          skipped
        </Trans>
      </Narrative>
      <Narrative purpose="guidance">
        {result.elapsedMs === null ? (
          <Trans>Practice leaves scores and ratings unchanged.</Trans>
        ) : (
          <Trans>Time used {formatPuzzleClock(result.elapsedMs)}</Trans>
        )}
      </Narrative>
      <Show when={result.invalid > 0}>
        <Narrative purpose="guidance">
          <Trans>Unavailable puzzles excluded: {result.invalid}</Trans>
        </Narrative>
      </Show>
      <Show when={result.retry.length > 0}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Retry missed puzzles`}
          run={props.retry}
        />
      </Show>
    </Section>
  );
}

function SprintStart(props: {
  mode: SprintMode;
  ready: boolean;
  runs: readonly SprintRun[] | null | undefined;
  again: boolean;
  puzzles: readonly SprintPuzzle[];
  practice: (puzzles: readonly SprintPuzzle[]) => void;
  play: () => void;
  onExit: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const label = () => {
    if (props.mode === 'survival')
      return props.again ? t`New streak` : t`Start survival`;
    return props.again ? t`New sprint` : t`Start 60-second sprint`;
  };
  return (
    <Show when={props.ready} fallback={<Loading scope="page" />}>
      <Show
        when={props.puzzles.length > 0}
        fallback={
          <Narrative purpose="guidance">
            <Trans>
              Finish a rated puzzle and sync it to this device to start
              practicing.
            </Trans>
          </Narrative>
        }
      >
        <Narrative purpose="guidance">
          <Trans>Puzzles ready: {props.puzzles.length}</Trans>
        </Narrative>
        <Action
          purpose="primary"
          scope="step"
          task="play"
          label={label()}
          run={props.play}
        />
      </Show>
      <Action
        scope="item"
        purpose="support"
        label={t`Back to puzzles`}
        run={props.onExit}
      />
      <Show when={props.runs === null || props.runs?.length}>
        <SprintHistory
          mode={props.mode}
          runs={props.runs ?? null}
          puzzles={props.puzzles}
          practice={props.practice}
        />
      </Show>
    </Show>
  );
}

function SprintBest(props: {
  mode: SprintMode;
  scores: ReturnType<typeof useSprintBest>;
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

function PracticeRules(props: { mode: SprintMode }): JSX.Element {
  const { t } = useLingui();
  return (
    <Details
      purpose="help"
      title={props.mode === 'survival' ? t`Survival rules` : t`Sprint rules`}
      toggleTestId="puzzle-practice-rules"
    >
      {props.mode === 'survival' ? <SurvivalRules /> : <SprintRules />}
    </Details>
  );
}

function SprintRules(): JSX.Element {
  return (
    <Narrative purpose="guidance">
      <Trans>
        You have 60 seconds to solve puzzles you’ve played before. Finish all
        the moves in a puzzle to score a point. If you skip or make a wrong
        move, you’ll go straight to the next puzzle. Your rating stays the same.
      </Trans>
    </Narrative>
  );
}

type Run = {
  mode: RunMode;
  puzzles: readonly SprintPuzzle[];
  scored: boolean;
};

type Report = {
  mode: SprintMode | 'practice';
  summary: SprintResult;
  retry?: SprintResult;
};

function useRuns(owner: string, mode: SprintMode) {
  const { puzzles, isLoading } = useSprintBank(owner);
  const scores = useSprintBest(owner, mode);
  const history = useSprintHistory(owner, mode);
  const [playing, start] = createSignal<Run | null>(null);
  const [result, setResult] = createSignal<Report | null>(null);
  const finish = (summary: SprintResult) => {
    const run = playing();
    if (!run) return;
    if (run.scored) {
      if (run.mode === 'timed') scores.record(summary.solved);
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
    practice: (misses: readonly SprintPuzzle[]) =>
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
    <SurvivalResults result={summary} retryResult={retry} retry={props.retry} />
  ) : (
    <PracticeResults result={summary} retry={props.retry} />
  );
}

function RunIntro(props: { mode: SprintMode }) {
  const mode = props.mode;
  return (
    <PuzzleRunIntro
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

/** A timed run of puzzles, with its running score and results. */
export function PuzzleSprint(props: {
  owner: string;
  mode: SprintMode;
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
        <SprintSetup
          mode={mode}
          result={result()?.summary ?? null}
          help={
            <Show when={!result()}>
              <PracticeRules mode={mode} />
            </Show>
          }
          report={
            <Show when={result()} keyed>
              {(report) => (
                <RunResults report={report} retry={() => state.retry(report)} />
              )}
            </Show>
          }
        >
          <Show when={!result()}>
            <RunIntro mode={mode} />
          </Show>
          <SprintBest mode={mode} scores={scores} />
          <SprintStart
            mode={mode}
            runs={state.runs()}
            ready={!state.isLoading()}
            again={
              mode === 'survival' ? !!result() : result()?.mode === 'timed'
            }
            puzzles={state.puzzles()}
            practice={state.practice}
            play={state.play}
            onExit={props.onExit}
          />
        </SprintSetup>
      }
    >
      {(run) => (
        <SprintPlay
          route={mode === 'timed' ? 'puzzle-sprint' : 'puzzle-survival'}
          mode={run.mode}
          puzzles={run.puzzles}
          finish={state.finish}
          recordStreak={scores.record}
        />
      )}
    </Show>
  );
}
