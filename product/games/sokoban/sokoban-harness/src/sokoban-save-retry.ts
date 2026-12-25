import { defineAction } from '@platform/test-runtime-shared/define-action';
import { contentClient } from '@product/game-puzzle-harness/content-actions';
import { refusePositionSave } from '@product/game-puzzle-harness/refuse-position-save';
import { fireEvent, within } from '@solidjs/testing-library';
import { playView, waitFor } from './sokoban-screen';
import type { SokobanHarness } from './sokoban-system';

export const stepRightWithoutSaving = defineAction({
  pool: false,
  name: 'stepRightWithoutSaving',
  act: async (s: SokobanHarness, device: string) => {
    const view = playView(s, device);
    const restore = await refusePositionSave(contentClient(s, device).db);
    try {
      fireEvent.keyDown(view.getByTestId('sokoban-board'), {
        key: 'ArrowRight',
      });
      await waitFor(
        s,
        () =>
          within(document.body).queryByText('Your change was not saved') !==
          null
      );
    } finally {
      await restore();
    }
  },
});

export const retryPositionSave = defineAction({
  pool: false,
  name: 'retryPositionSave',
  act: async (s: SokobanHarness, device: string) => {
    const view = playView(s, device);
    fireEvent.click(
      within(document.body).getByRole('button', { name: 'Retry' })
    );
    await waitFor(
      s,
      () =>
        view.getByTestId('content-position-save-status').textContent ===
        'Progress saved on this device.'
    );
  },
});
