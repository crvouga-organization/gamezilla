import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SessionState } from '@platform/ui-semantic-client/semantic-session';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { ReviewMoves } from '@product/game-ui-client/game-subject';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

// regression: replay-stands-still-while-updates-arrive
test('a playing replay moves on while the space keeps updating', () => {
  const time = createHarnessClock();
  const [ply, seek] = createSignal(0);
  const [space, update] = createSignal({ readOnly: false });
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content">
        <SessionState
          value={{
            content: null,
            get readOnly() {
              return space().readOnly;
            },
          }}
        >
          <ReviewMoves source="replay" total={3} ply={ply()} onSeek={seek} />
        </SessionState>
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(screen.getByTestId('game-history-review-play'));
  flush();
  const shown: number[] = [];
  for (let updates = 0; updates < 6; updates++) {
    time.clock.advance(600);
    update({ readOnly: false });
    flush();
    shown.push(ply());
  }
  expect(shown).toEqual([0, 1, 1, 2, 2, 3]);
});
