import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
import { pushPractice } from '@product/sokoban-client/sokoban-board-view';
import {
  playedTwoCrates,
  TWO_CRATES,
} from '@product/sokoban-client/sokoban-player.example';
import { playedPosition } from '@product/sokoban-harness/play-controls';
import {
  moveSokobanWorker,
  redoSokobanMove,
  undoSokobanMove,
} from '@product/sokoban-harness/sokoban-play';
import {
  closeSokobanResult,
  reopenSokobanSolution,
  reviewSokobanSolution,
} from '@product/sokoban-harness/sokoban-review';
import { playView } from '@product/sokoban-harness/sokoban-screen';
import { startStarterPuzzle } from '@product/sokoban-harness/sokoban-starter';
import type { SokobanHarness } from '@product/sokoban-harness/sokoban-system';
import { SOKOBAN_TARGET } from '@product/sokoban-harness/sokoban-system';
import { encodeSokobanAction } from '@product/sokoban-shared/sokoban-position';
import { sokobanReplay } from '@product/sokoban-shared/sokoban-puzzle-packs';
import { screen } from '@solidjs/testing-library';

const device = 'alice:phone';

function detourReplay() {
  const moves = [
    'right',
    'right',
    'down',
    'left',
    'left',
    'up',
    'up',
    'right',
    'right',
  ] as const;
  const replay = sokobanReplay(
    TWO_CRATES,
    playedTwoCrates(moves),
    moves.map(encodeSokobanAction)
  );
  if (!replay) throw new Error('Missing solved route');
  return replay;
}

test('a push drill starts after the previous push and scores just the chosen leg', () => {
  const replay = detourReplay();
  const saved = replay.frame(8);
  const drill = pushPractice(replay, 8);
  if (!drill) throw new Error('Missing third push');
  expect(drill.board).toEqual(replay.frame(2).board);
  expect(drill.saved).toBe(6);
  expect(drill.shortest).toBe(4);
  expect(drill.push).toMatchObject({ from: 'C3', to: 'D3' });
  for (const path of ['llur', 'dlluur']) {
    let position = drill.initial;
    for (const action of path) {
      const next = drill.move(position, action);
      if (!next) throw new Error('Refused a valid step');
      expect(next.kind).toBe(action === 'r' ? 'complete' : 'walk');
      position = next.position;
    }
    expect(position.moves).toBe(path.length);
    expect(position.crates).toEqual(saved.board.crates);
    expect(position.worker).toEqual(saved.board.worker);
    expect(drill.move(position, 'r')).toBeNull();
  }
  expect(replay.frame(8)).toEqual(saved);
  expect(drill.initial.moves).toBe(0);
});

test('a wrong direction on the right crate cannot change the practice position', () => {
  const replay = detourReplay();
  const drill = pushPractice(replay, 8);
  if (!drill) throw new Error('Missing third push');
  const up = drill.move(drill.initial, 'u');
  if (!up) throw new Error('Missing walk to D3');
  expect(drill.move(up.position, 'l')).toEqual({
    kind: 'other',
    position: up.position,
  });
  expect(drill.move(drill.initial, 'r')).toEqual({
    kind: 'other',
    position: drill.initial,
  });
  expect(drill.move(drill.initial, 'bad')).toBeNull();
  expect(drill.move(drill.initial, 'd')?.kind).toBe('walk');
  for (const step of [0, 1.5, 3, 7, 10])
    expect(pushPractice(replay, step)).toBeNull();
  for (const step of [1, 2, 9]) {
    const immediate = pushPractice(replay, step);
    if (!immediate) throw new Error('Missing adjacent push');
    expect(immediate.shortest).toBe(1);
    expect(immediate.move(immediate.initial, 'r')?.kind).toBe('complete');
  }
});

async function practiceFirstPush(run: SystemScript<SokobanHarness>) {
  const status = () =>
    screen.getByTestId('sokoban-practice-status').textContent;
  await run.apply(reviewSokobanSolution, device, 'Practice this push');
  expect(status()).toContain('Push C3 to C4 · Moves 0 · Shortest 2');
  expect(screen.queryByTestId('sokoban-review-move')).toBeNull();
  await run.apply(reviewSokobanSolution, device, 'ArrowRight');
  expect(status()).toContain('Moves 1');
  await run.apply(reviewSokobanSolution, device, 'Reset push');
  expect(status()).toContain('Moves 0');
  for (const key of [
    'ArrowRight',
    'ArrowLeft',
    'ArrowRight',
    'ArrowDown',
  ] as const)
    await run.apply(reviewSokobanSolution, device, key);
  expect(status()).toContain('Reached C4 in 4 moves. Try it in 2.');
  expect(screen.queryByTestId('sokoban-practice-board')).toBeNull();
  await run.apply(reviewSokobanSolution, device, 'Try again');
  await run.apply(reviewSokobanSolution, device, 'ArrowRight');
  await run.apply(reviewSokobanSolution, device, 'ArrowDown');
  expect(status()).toContain('Shortest route! Down from 4 moves to 2.');
  expect(screen.getByTestId('sokoban-counts').getAttribute('data-moves')).toBe(
    '9'
  );
  await run.apply(reviewSokobanSolution, device, 'Back to review');
  expect(screen.queryByTestId('sokoban-practice-status')).toBeNull();
}

async function reviewSavedMoves(run: SystemScript<SokobanHarness>) {
  await run.apply(reviewSokobanSolution, device, 'sokoban-review');
  const summary = () => screen.getByTestId('sokoban-review-move').textContent;
  expect(summary()).toContain('Move 0 of 9 · Pushes 0 of 4');
  expect(
    screen.queryByRole('button', { name: 'Practice this push' })
  ).toBeNull();
  expect(screen.getByText('Your walk · right, left, right')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Previous move' })).toBeDisabled();
  expect(
    screen.getByTestId('sokoban-previous-push').hasAttribute('disabled')
  ).toBe(true);
  await run.apply(reviewSokobanSolution, device, 'sokoban-next-push');
  expect(summary()).toContain('Move 4 of 9 · Pushes 1 of 4');
  expect(summary()).toContain('Pushed a crate from C3 to C4.');
  await practiceFirstPush(run);
  expect(summary()).toContain('Move 4 of 9 · Pushes 1 of 4');
  expect(
    screen.getByTestId('sokoban-preview-tile-23').getAttribute('aria-label')
  ).toBe('C4: floor, crate');
  await run.apply(reviewSokobanSolution, device, 'Next move');
  expect(summary()).toContain('Walked to B3.');
  await run.apply(reviewSokobanSolution, device, 'sokoban-next-push');
  expect(summary()).toContain('Move 7 of 9 · Pushes 2 of 4');
  await run.apply(reviewSokobanSolution, device, 'sokoban-previous-push');
  expect(summary()).toContain('Move 4 of 9 · Pushes 1 of 4');
  await run.apply(reviewSokobanSolution, device, 'Show finish');
  expect(summary()).toContain('Move 9 of 9 · Pushes 4 of 4');
  expect(summary()).toContain('onto goal F4');
  expect(screen.getByTestId('sokoban-next-push').hasAttribute('disabled')).toBe(
    true
  );
  expect(screen.getByRole('button', { name: 'Next move' })).toBeDisabled();
  await run.apply(reviewSokobanSolution, device, 'Previous move');
  expect(summary()).toContain('Move 8 of 9');
  await run.apply(reviewSokobanSolution, device, 'Show starting board');
  expect(summary()).toContain('Move 0 of 9');
  await run.apply(reviewSokobanSolution, device, 'sokoban-review-close');
}

test('a reopened solo solution keeps the saved detour and reviews pushes without changing the attempt', async () => {
  await using run = await SOKOBAN_TARGET.open(exampleSetup('3c07fd9849a2e511'));
  await run.apply(startStarterPuzzle, device, 1);
  const moves = [
    'right',
    'left',
    'right',
    'down',
    'left',
    'down',
    'right',
    'right',
    'right',
  ] as const;
  for (const direction of moves)
    await run.apply(moveSokobanWorker, device, direction);
  await run.apply(closeSokobanResult, device);
  await run.apply(moveSokobanWorker, device, 'left');
  await run.apply(undoSokobanMove, device);
  const saved = await run.read((s) => playedPosition(s, device));
  expect(saved?.position).toMatchObject({ moves: 9, pushes: 4 });
  await run.apply(reopenSokobanSolution, device);
  await reviewSavedMoves(run);
  expect(await run.read((s) => playedPosition(s, device))).toEqual(saved);
  await run.apply(undoSokobanMove, device);
  expect(
    await run.read((s) => playView(s, device).queryByTestId('sokoban-review'))
  ).toBeNull();
  await run.apply(redoSokobanMove, device);
  expect(
    await run.read(
      (s) => playView(s, device).queryByTestId('sokoban-review') !== null
    )
  ).toBe(true);
}, 30_000);
