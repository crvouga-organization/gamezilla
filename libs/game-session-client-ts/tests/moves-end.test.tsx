import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, untrack } from 'solid-js';
import { frameProps, mountFrame, record } from './frame-fixture';

afterEach(cleanup);

for (const mode of ['vs-human', 'vs-bot'] as const) {
  test(`${mode} keeps Moves open and read-only at End`, () => {
    const [ply, seek] = createSignal(2);
    const [reviewing, setReviewing] = createSignal(false);
    untrack(() =>
      mountFrame(
        () =>
          frameProps({
            record: record(['4', '4'], { displayedPly: ply() }),
            onSeek: seek,
            onReviewing: setReviewing,
            onReturnLive: () => seek(2),
          }),
        390,
        mode
      )
    );
    fireEvent.click(screen.getByTestId('game-session-review-move-1'));
    expect(untrack(ply)).toBe(1);
    fireEvent.click(screen.getByTestId('game-session-review-live'));
    expect(untrack(ply)).toBe(2);
    expect(untrack(reviewing)).toBe(true);
    fireEvent.click(screen.getByTestId('game-session-back-to-live'));
    expect(untrack(reviewing)).toBe(false);
  });
}
