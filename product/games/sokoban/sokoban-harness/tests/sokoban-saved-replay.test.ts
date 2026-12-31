import { expect, test } from 'bun:test';
import { exampleSetup } from '@platform/deterministic-scenario-shared/script-lifecycle';
import type { SystemScript } from '@platform/deterministic-scenario-shared/system-script';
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
import { screen } from '@solidjs/testing-library';

const device = 'alice:phone';

async function reviewSavedMoves(run: SystemScript<SokobanHarness>) {
  await run.apply(reviewSokobanSolution, device, 'sokoban-review');
  const summary = () => screen.getByTestId('sokoban-review-move').textContent;
  expect(summary()).toContain('Move 0 of 9 · Pushes 0 of 4');
  expect(screen.getByText('Your walk · right, left, right')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Previous move' })).toBeDisabled();
  expect(
    screen.getByTestId('sokoban-previous-push').hasAttribute('disabled')
  ).toBe(true);
  await run.apply(reviewSokobanSolution, device, 'sokoban-next-push');
  expect(summary()).toContain('Move 4 of 9 · Pushes 1 of 4');
  expect(summary()).toContain('Pushed a crate from C3 to C4.');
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
