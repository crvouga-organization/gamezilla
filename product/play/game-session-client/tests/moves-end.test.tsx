import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, record } from './frame-fixture';

afterEach(cleanup);

for (const mode of ['vs-human', 'vs-bot'] as const) {
  test(`${mode} keeps Moves open and read-only at End`, () => {
    const [ply, seek] = createSignal(2);
    const [reviewing, setReviewing] = createSignal(false);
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
    );
    fireEvent.click(screen.getByTestId('board-moves'));
    fireEvent.click(screen.getByTestId('game-session-review-move-1'));
    expect(ply()).toBe(1);
    fireEvent.click(screen.getByTestId('game-session-review-live'));
    expect(ply()).toBe(2);
    expect(reviewing()).toBe(true);
    fireEvent.click(screen.getByTestId('game-session-back-to-live'));
    expect(reviewing()).toBe(false);
  });
}

// regression: session-watchers-lose-the-moves
test.each(['active', 'completed'] as const)(
  'a device that only watches a game in the %p phase reads its moves from the bar of the space',
  (phase) => {
    const [ply, seek] = createSignal(2);
    mountFrame(
      () =>
        frameProps({
          phase,
          record: record(['4', '4'], { displayedPly: ply() }),
          onSeek: seek,
          onReturnLive: () => seek(2),
          onOpenHistory: () => undefined,
        }),
      390,
      'vs-human',
      { access: 'mirror', bar: true }
    );
    expect(screen.queryByTestId('board-moves')).toBeNull();
    const moves = screen.getByRole('button', { name: 'Moves' });
    fireEvent.click(moves);
    flush();
    const first = screen.getByTestId('game-session-review-move-1');
    expect(first.closest('fieldset:disabled')).toBeNull();
    expect(screen.queryByTestId('space-board-moves')).toBeNull();
    fireEvent.click(first);
    flush();
    expect(ply()).toBe(1);
    fireEvent.click(screen.getByTestId('game-session-back-to-live'));
    flush();
    expect(ply()).toBe(2);
    expect(screen.getByRole('button', { name: 'Moves' })).toBeEnabled();
  }
);

test.each([true, false])(
  'history opens from the header alone with turns set to %p',
  (turns) => {
    let opened = 0;
    mountFrame(() =>
      frameProps({
        record: record(turns ? ['e4'] : [], { turns }),
        onOpenHistory: () => {
          opened++;
        },
      })
    );
    const trigger = screen.getByTestId('board-moves');
    expect(trigger.closest('[data-game-heading]')).toBeTruthy();
    expect(screen.queryByTestId('game-session-history-stats')).toBeNull();
    fireEvent.click(trigger);
    expect(Boolean(screen.queryByTestId('game-session-record'))).toBe(turns);
    fireEvent.click(screen.getByTestId('game-session-history-stats'));
    expect(opened).toBe(1);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  }
);
