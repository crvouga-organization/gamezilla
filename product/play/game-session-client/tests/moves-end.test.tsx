import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, record } from './frame-fixture';

afterEach(cleanup);

for (const mode of ['vs-human', 'vs-bot'] as const) {
  test(`${mode} announces a column when a disc lands and keeps the move record compact`, () => {
    const [moves, advance] = createSignal(['1']);
    const view = mountFrame(
      () =>
        frameProps({
          record: record(moves(), { moveHeading: 'Column' }),
        }),
      390,
      mode
    );
    expect(screen.queryByText('Column 1')).toBeNull();
    advance(['1', '2']);
    flush();
    expect(
      screen.getByText('Column 2').closest('[role="status"]')
    ).toBeTruthy();
    view.clock.advance(2000);
    flush();
    expect(screen.queryByText('Column 2')).toBeNull();
    advance(['1', '2', 'Pop 2']);
    flush();
    expect(screen.getByText('Pop 2').closest('[role="status"]')).toBeTruthy();
    fireEvent.click(screen.getByTestId('board-moves'));
    const second = screen.getByTestId('game-session-review-move-2');
    expect(second.textContent).toBe('2');
    expect(second.getAttribute('aria-label')).toContain('column 2');
    const third = screen.getByTestId('game-session-review-move-3');
    expect(third.getAttribute('aria-label')).toContain('Move 3 · Pop 2');
  });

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

test.each([
  ['Column', 'Pop 2'],
  ['', 'Nf3'],
  ['', '3'],
] as const)('the %p move notice preserves %p', (moveHeading, label) => {
  const [moves, advance] = createSignal<string[]>([]);
  mountFrame(
    () => frameProps({ record: record(moves(), { moveHeading }) }),
    1440
  );
  advance([label]);
  flush();
  expect(screen.getByText(label).closest('[role="status"]')).toBeTruthy();
});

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
