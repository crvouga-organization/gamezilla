import { afterEach, beforeAll, expect, test } from 'bun:test';
import { prefetchDeferred } from '@platform/async-shared/deferred';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameReplayScreenView } from '@product/game-session-client/game-replay-screen-view';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

beforeAll(prefetchDeferred);
afterEach(cleanup);

function mountReplay(
  moves: readonly { readonly label: string; readonly sideLabel?: string }[],
  heading = '',
  start = 0
) {
  const time = createHarnessClock();
  const [ply, seek] = createSignal(start);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
        <GameReplayScreenView
          players={[]}
          outcome="won"
          endedAt={null}
          ply={ply()}
          moves={moves}
          moveHeading={heading}
          position={'fixture:' + ply()}
          board="Board"
          onSeek={seek}
          onBack={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return ply;
}

test('a replay names the column for a drop and keeps the action for a pop', () => {
  mountReplay(
    [
      { label: '1' },
      { label: '7' },
      { label: 'Pop 1', sideLabel: 'Red circle' },
      { label: '6', sideLabel: 'Yellow diamond' },
      { label: '3' },
    ],
    'Column',
    3
  );
  const current = screen.getByTestId('game-history-review-move');
  expect(current).toHaveTextContent('Pop 1');
  expect(current).not.toHaveTextContent('Column Pop 1');
  expect(screen.getByTestId('game-history-review-move-3')).toHaveAccessibleName(
    'Move 3 · Pop 1, Red circle'
  );
  fireEvent.keyDown(document, { key: 'ArrowRight' });
  flush();
  expect(current).toHaveTextContent('Column 6');
  expect(screen.getByTestId('game-history-review-move-4')).toHaveAccessibleName(
    'Move 4 · column 6, Yellow diamond'
  );
});

test('a long replay formats only a window and keeps the full keyboard range', () => {
  let reads = 0;
  const moves = Array.from({ length: 5000 }, (_, index) => ({
    get label() {
      reads++;
      return 'Play ' + String(index + 1);
    },
  }));
  const ply = mountReplay(moves);
  expect(reads).toBeLessThan(200);
  reads = 0;
  fireEvent.keyDown(document, { key: 'End' });
  flush();
  expect(ply()).toBe(moves.length);
  const final = screen.getByTestId('game-history-review-move-5000');
  expect(final).toHaveAttribute('aria-current', 'step');
  expect(final).toHaveAttribute('aria-label', 'Move 5000 · Play 5000');
  expect(reads).toBeLessThan(200);
  reads = 0;
  fireEvent.keyDown(document, { key: 'ArrowLeft' });
  flush();
  expect(ply()).toBe(4999);
  expect(reads).toBeLessThan(10);
  expect(screen.getByTestId('game-history-review-move-5000')).toBe(final);
});
