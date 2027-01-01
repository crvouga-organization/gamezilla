import { present } from '@platform/assert-shared/present';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { dismissSolvedOverlay } from './play-controls';
import {
  openAttemptOnScreen,
  playView,
  screensOf,
  waitFor,
} from './sokoban-screen';
import type { SokobanHarness } from './sokoban-system';

export const focusSokobanBoard = defineAction({
  name: 'focusSokobanBoard',
  pool: false,
  act: (s: SokobanHarness, device: string) =>
    playView(s, device).getByTestId('sokoban-board').focus(),
});

export const closeSokobanResult = defineAction({
  name: 'closeSokobanResult',
  pool: false,
  act: (s: SokobanHarness, device: string) =>
    dismissSolvedOverlay(playView(s, device)),
});

export const reopenSokobanSolution = defineAction({
  name: 'reopenSokobanSolution',
  pool: false,
  act: async (s: SokobanHarness, device: string) => {
    const attempt = present(screensOf(s, device).play, 'open attempt');
    const view = await openAttemptOnScreen(s, device, attempt.attemptId);
    await waitFor(s, () => view.queryByTestId('sokoban-review') !== null);
    dismissSolvedOverlay(view);
  },
});

type Control =
  | 'Practice this push'
  | 'Reset push'
  | 'Try again'
  | 'Back to review'
  | 'ArrowRight'
  | 'ArrowLeft'
  | 'ArrowDown'
  | 'sokoban-review'
  | 'sokoban-next-push'
  | 'sokoban-previous-push'
  | 'sokoban-review-close'
  | 'Next move'
  | 'Show finish'
  | 'Previous move'
  | 'Show starting board';

export const reviewSokobanSolution = defineAction({
  name: 'reviewSokobanSolution',
  pool: false,
  act: (s: SokobanHarness, device: string, control: Control) => {
    const view = playView(s, device);
    if (control.startsWith('Arrow')) {
      const board = view.getByTestId('sokoban-practice-board');
      fireEvent.keyDown(board, { key: control });
      fireEvent.keyUp(board, { key: control });
      flush();
      return;
    }
    const button = control.startsWith('sokoban-')
      ? view.getByTestId(control)
      : view.getByRole('button', { name: control });
    fireEvent.click(button);
    flush();
  },
});
