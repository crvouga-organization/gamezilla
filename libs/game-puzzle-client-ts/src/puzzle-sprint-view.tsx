import { PUZZLE_REPLY_WINDOW_MS } from '@libs/game-puzzle-shared-ts/opponent-stage';
import { formatPuzzleClock } from '@libs/game-puzzle-shared-ts/puzzle-clock';
import { Attempt } from '@pkgs/game-companion-client-ts/review';
import { Preparation } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useGamePresentation } from '@pkgs/turn-game-client-ts/turn-games-context';
import { puzzleLineLayout } from '@pkgs/turn-game-shared-ts/game-puzzles';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Heading,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import { createSignal, dynamicComponent, Show } from 'solid-js';
import { PuzzleClockLabel } from './puzzle-clock-label';
import { usePuzzleGame } from './puzzle-game-context';
import type { SprintPuzzle, SprintResult } from './puzzle-sprint';
import { PuzzleStatusHeader } from './puzzle-status-header';
import { usePuzzleOpponentMoveStage } from './use-puzzle-opponent-move-stage';
import { usePuzzleSprint, useSprintBest } from './use-puzzle-sprint';
import { useSprintBank } from './use-sprint-bank';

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
      <Action
        scope="turn"
        purpose="alternative"
        label={t`Skip puzzle`}
        run={props.run.skip}
      />
      <Action
        scope="turn"
        purpose="support"
        label={t`End sprint`}
        run={props.run.end}
      />
    </Section>
  );
}

function SprintPlay(props: {
  puzzles: readonly SprintPuzzle[];
  finish: (result: SprintResult) => void;
}): JSX.Element {
  const presentation = useGamePresentation();
  const run = usePuzzleSprint(props.puzzles, props.finish);
  const { game, client } = usePuzzleGame();
  const first = puzzleLineLayout(game.puzzles).start;
  return (
    <Show when={run.current()}>
      {(puzzle) => (
        <Attempt
          route="puzzle-sprint"
          supportsMoveBrowsing={client.supportsMoveBrowsing === true}
          task="attempt"
          title={<Trans>Puzzle sprint</Trans>}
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

function Results(props: {
  result: SprintResult;
  retry: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const result = props.result;
  return (
    <Section purpose="report">
      <Narrative purpose="result">
        {result.expired ? t`Time’s up` : t`Sprint complete`}
      </Narrative>
      <Narrative purpose="guidance" update="event">
        <Trans>
          {result.solved} solved · {result.wrong} wrong · {result.skipped}{' '}
          skipped
        </Trans>
      </Narrative>
      <Narrative purpose="guidance">
        <Trans>Time used {formatPuzzleClock(result.elapsedMs)}</Trans>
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
  ready: boolean;
  again: boolean;
  total: number;
  play: () => void;
  onExit: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.ready} fallback={<Loading scope="page" />}>
      <Show
        when={props.total > 0}
        fallback={
          <Narrative purpose="guidance">
            <Trans>
              Finish a rated puzzle and sync it to this device to start a
              sprint.
            </Trans>
          </Narrative>
        }
      >
        <Narrative purpose="guidance">
          <Trans>Puzzles ready: {props.total}</Trans>
        </Narrative>
        <Action
          scope="step"
          task="play"
          label={props.again ? t`New sprint` : t`Start 60-second sprint`}
          run={props.play}
        />
      </Show>
      <Action
        scope="item"
        purpose="support"
        label={t`Back to puzzles`}
        run={props.onExit}
      />
    </Show>
  );
}

function SprintBest(props: {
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
          <Trans>Best on this device: {props.scores.best()} solved</Trans>
        </Narrative>
      </Show>
    </Show>
  );
}

function SprintRules(): JSX.Element {
  return (
    <Narrative purpose="guidance">
      <Trans>
        Solve as many full lines as you can in 60 seconds. A wrong move or skip
        advances to the next puzzle. Practice uses your past rated puzzles. Your
        rating stays the same.
      </Trans>
    </Narrative>
  );
}

export function PuzzleSprint(props: {
  owner: string;
  onExit: () => void;
}): JSX.Element {
  const { puzzles, isLoading } = useSprintBank(props.owner);
  const scores = useSprintBest(props.owner);
  const [playing, start] = createSignal<readonly SprintPuzzle[] | null>(null);
  const [result, setResult] = createSignal<SprintResult | null>(null);
  const finish = (summary: SprintResult) => {
    scores.record(summary.solved);
    setResult(summary);
    start(null);
  };
  return (
    <Show
      when={playing()}
      keyed
      fallback={
        <Preparation activity="table" id="puzzle-sprint-setup">
          <Section purpose="directory">
            <Heading purpose="section">
              <Trans>Puzzle sprint</Trans>
            </Heading>
            <Show when={result()} keyed fallback={<SprintRules />}>
              {(summary) => (
                <Results result={summary} retry={() => start(summary.retry)} />
              )}
            </Show>
            <SprintBest scores={scores} />
            <SprintStart
              ready={!isLoading()}
              again={!!result()}
              total={puzzles().length}
              play={() => start(puzzles())}
              onExit={props.onExit}
            />
          </Section>
        </Preparation>
      }
    >
      {(bank) => <SprintPlay puzzles={bank} finish={finish} />}
    </Show>
  );
}
