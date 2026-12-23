import { present } from '@pkgs/assert-root-shared-ts/present';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { dismissSolvedOverlay } from './sokoban-play';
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
    const button = control.startsWith('sokoban-')
      ? view.getByTestId(control)
      : view.getByRole('button', { name: control });
    fireEvent.click(button);
    flush();
  },
});
