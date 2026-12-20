import { expect, test } from 'bun:test';
import {
  moveSokobanWorker,
  playedPosition,
  redoSokobanMove,
  undoSokobanMove,
} from '@libs/sokoban-harness-ts/sokoban-play';
import {
  openAttemptOnScreen,
  playView,
  screensOf,
  waitFor,
} from '@libs/sokoban-harness-ts/sokoban-screen';
import { startStarterPuzzle } from '@libs/sokoban-harness-ts/sokoban-starter';
import { sokobanSystem } from '@libs/sokoban-harness-ts/sokoban-system';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

const device = 'alice:phone';

function click(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

function reviewSavedMoves() {
  click('sokoban-review');
  const summary = () => screen.getByTestId('sokoban-review-move').textContent;
  expect(summary()).toContain('Move 0 of 9 · Pushes 0 of 4');
  expect(screen.getByText('Your walk · right, left, right')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Previous move' })).toBeDisabled();
  expect(
    screen.getByTestId('sokoban-previous-push').hasAttribute('disabled')
  ).toBe(true);
  click('sokoban-next-push');
  expect(summary()).toContain('Move 4 of 9 · Pushes 1 of 4');
  expect(summary()).toContain('Pushed a crate from C3 to C4.');
  expect(
    screen.getByTestId('sokoban-preview-tile-23').getAttribute('aria-label')
  ).toBe('C4: floor, crate');
  fireEvent.click(screen.getByRole('button', { name: 'Next move' }));
  flush();
  expect(summary()).toContain('Walked to B3.');
  click('sokoban-next-push');
  expect(summary()).toContain('Move 7 of 9 · Pushes 2 of 4');
  click('sokoban-previous-push');
  expect(summary()).toContain('Move 4 of 9 · Pushes 1 of 4');
  fireEvent.click(screen.getByRole('button', { name: 'Show finish' }));
  flush();
  expect(summary()).toContain('Move 9 of 9 · Pushes 4 of 4');
  expect(summary()).toContain('onto goal F4');
  expect(screen.getByTestId('sokoban-next-push').hasAttribute('disabled')).toBe(
    true
  );
  expect(screen.getByRole('button', { name: 'Next move' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Previous move' }));
  flush();
  expect(summary()).toContain('Move 8 of 9');
  fireEvent.click(screen.getByRole('button', { name: 'Show starting board' }));
  flush();
  expect(summary()).toContain('Move 0 of 9');
  click('sokoban-review-close');
}

test('a reopened solo solution keeps the saved detour and reviews pushes without changing the attempt', async () => {
  await using run = await sokobanSystem.run({ seed: '3c07fd9849a2e511' });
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
  if (screen.queryByTestId('game-result-close')) click('game-result-close');
  await run.apply(moveSokobanWorker, device, 'left');
  await run.apply(undoSokobanMove, device);
  const saved = await run.read((s) => playedPosition(s, device));
  expect(saved?.position).toMatchObject({ moves: 9, pushes: 4 });
  await run.read(async (s) => {
    const attempt = present(screensOf(s, device).play, 'open attempt');
    const view = await openAttemptOnScreen(s, device, attempt.attemptId);
    await waitFor(s, () => view.queryByTestId('sokoban-review') !== null);
    if (view.queryByTestId('game-result-close')) click('game-result-close');
  });
  reviewSavedMoves();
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
