import { expect } from 'bun:test';
import { playedPosition } from '@product/sokoban-harness/play-controls';
import { shownPlay } from '@product/sokoban-harness/sokoban-play';
import {
  retryPositionSave,
  stepRightWithoutSaving,
} from '@product/sokoban-harness/sokoban-save-retry';
import { playView } from '@product/sokoban-harness/sokoban-screen';
import { Given, Then, When } from './world';

const device = 'bob:phone';

When('Bob steps right but his device cannot save the move', (w) =>
  w.s.apply(stepRightWithoutSaving, device)
);
Then('Bob sees that his previous position is still saved', async (w) => {
  expect(
    await w.s.read(
      (s) =>
        playView(s, device).getByTestId('content-position-save-status')
          .textContent
    )
  ).toBe('Your previous position is still saved on this device.');
  expect((await w.s.read(playedPosition, device))?.position).toMatchObject({
    moves: 0,
    worker: { x: 1, y: 1 },
  });
});
Given('Bob stepped right once but his device could not save the move', (w) =>
  w.s.apply(stepRightWithoutSaving, device)
);
When('Bob retries the move after his device can save again', (w) =>
  w.s.apply(retryPositionSave, device)
);
Then('Bob sees one saved step to the right', async (w) => {
  expect((await w.s.read(playedPosition, device))?.position).toMatchObject({
    moves: 1,
    worker: { x: 2, y: 1 },
  });
  expect(await w.s.read(shownPlay, device)).toMatchObject({
    moves: 1,
    pushes: 0,
  });
});
