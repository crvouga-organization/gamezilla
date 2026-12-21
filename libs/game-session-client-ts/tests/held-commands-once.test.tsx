import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import { cleanup, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame } from './frame-fixture';

afterEach(cleanup);

// regression: held-game-commands-drawn-twice
test('while a move waits, the phone bar holds one Offer draw and one Resign', () => {
  mountFrame(
    () =>
      frameProps({
        play: { ...FRAME_NO_PLAY, heldOfferDraw: true, heldResign: true },
      }),
    390
  );
  expect(screen.getAllByTestId('game-session-offer-draw-held')).toHaveLength(1);
  expect(screen.getAllByTestId('game-session-resign-held')).toHaveLength(1);
});
