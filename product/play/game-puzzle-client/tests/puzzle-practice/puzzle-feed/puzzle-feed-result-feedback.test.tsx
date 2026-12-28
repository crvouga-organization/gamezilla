import { afterEach, expect, test } from 'bun:test';
import type { GameCue } from '@platform/turn-game-shared/game-cue';
import { usePuzzleFeedback } from '@product/game-puzzle-client/use-puzzle-feedback';
import { usePuzzleStatusFeedback } from '@product/game-puzzle-client/use-puzzle-status-feedback';
import type { PuzzleOutcomeKind } from '@product/game-puzzle-shared/interaction-entities';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { mountPlay, SOLVED, VIEW } from './puzzle-feed-play-view-fixture';

afterEach(cleanup);

function attempt() {
  const heard: GameCue[] = [];
  const [puzzleId, setPuzzleId] = createSignal('first');
  const [status, setStatus] = createSignal<SolveStatus>('solving');
  const [outcome, setOutcome] = createSignal<PuzzleOutcomeKind | null>(null);
  function Listen() {
    usePuzzleStatusFeedback({
      puzzleId,
      status,
      outcome,
      feedback: usePuzzleFeedback(),
    });
    return null;
  }
  render(() => (
    <GameCuePortProvider port={{ play: (cue) => heard.push(cue) }}>
      <Listen />
    </GameCuePortProvider>
  ));
  const play = (step: SolveStatus) => {
    setStatus(step);
    flush();
  };
  return { heard, play, status, outcome, setOutcome, setPuzzleId };
}

test('finishing a failed attempt acknowledges the last move without celebrating', () => {
  const run = attempt();
  const [rated, setRated] = createSignal(false);
  mountPlay({
    get status() {
      return run.status();
    },
    get statusKind() {
      return run.outcome() === 'failed' ? 'failed' : 'started';
    },
    get result(): typeof VIEW.result {
      return rated()
        ? {
            ...VIEW.result,
            completion: {
              outcome: 'failed',
              ratingBefore: 1500,
              ratingAfter: 1491,
              delta: -9,
              streak: 0,
              puzzleRating: 1702,
              rated: true,
            },
          }
        : VIEW.result;
    },
  });
  const board = screen.getByTestId('board');
  run.setOutcome('failed');
  run.play('wrong');
  run.play('solving');
  run.play('solved');
  expect(board.closest('[data-puzzle-flash]')).toBeNull();
  expect(screen.getByTestId('puzzle-feed-status-label')).toHaveTextContent(
    'Failed'
  );
  expect(screen.getByText('Attempt recorded as failed')).toBeVisible();
  setRated(true);
  flush();
  expect(screen.queryByRole('img', { name: /of 3 stars/ })).toBeNull();
  expect(board.closest('[data-puzzle-flash]')).toBeNull();
  expect(run.heard).toEqual(['puzzle-wrong', 'puzzle-correct']);
});

test('a restored failed attempt uses its recorded outcome even without seeing the miss', () => {
  const run = attempt();
  run.setOutcome('failed');
  run.play('solved');
  expect(run.heard).toEqual(['puzzle-correct']);
});

test('a retry remembers the miss while data loads and resets for a fresh attempt', () => {
  const run = attempt();
  run.play('wrong');
  run.play('solving');
  run.play('solved');
  expect(run.heard).toEqual(['puzzle-wrong', 'puzzle-correct']);
  run.setOutcome('failed');
  flush();
  run.setOutcome(null);
  run.play('solving');
  run.play('solved');
  expect(run.heard).toEqual([
    'puzzle-wrong',
    'puzzle-correct',
    'puzzle-solved',
  ]);
});

test('a new puzzle can celebrate a clean solve after a miss on the previous one', () => {
  const run = attempt();
  run.play('wrong');
  run.play('solving');
  run.setPuzzleId('second');
  flush();
  mountPlay({
    ...SOLVED,
    get status() {
      return run.status();
    },
  });
  run.setOutcome('solved');
  run.play('solved');
  expect(
    screen.getByTestId('board').closest('[data-puzzle-flash]')
  ).not.toBeNull();
  expect(run.heard).toEqual(['puzzle-wrong', 'puzzle-solved']);
});
