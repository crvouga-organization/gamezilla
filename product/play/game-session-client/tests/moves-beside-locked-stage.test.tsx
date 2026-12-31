import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameVisit, VisitSession } from '@product/space-ui-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FrameScenario, frameProps, record } from './frame-fixture';

afterEach(cleanup);

function press(testId: string) {
  const control = screen.getByTestId(testId);
  expect(control.closest('[disabled]')).toBeNull();
  fireEvent.click(control);
  flush();
}

function mountVisit(mode: 'vs-human' | 'vs-bot', width: number) {
  const { clock, timers } = createHarnessClock();
  const [locked, setLocked] = createSignal(true);
  const [ply, seek] = createSignal(2);
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width, height: 844 }}>
        <VisitSession access={locked() ? 'mirror' : 'active'}>
          <GameVisit back={() => undefined}>
            <FrameScenario
              mode={mode}
              session={() =>
                frameProps({
                  record: record(['4', '4'], { displayedPly: ply() }),
                  onSeek: seek,
                  onReturnLive: () => seek(2),
                })
              }
            />
          </GameVisit>
        </VisitSession>
      </TaskContext>
    </ClockProvider>
  ));
  const lock = (next: boolean) => {
    setLocked(next);
    flush();
  };
  return { ply, lock };
}

const PLACES = [
  ['vs-human', 390],
  ['vs-human', 1440],
  ['vs-bot', 390],
  ['vs-bot', 1440],
] as const;

// regression: a-locked-stage-hid-the-list-of-moves
test.each(PLACES)(
  'a %s watcher at %i px looks back at the moves and returns while the stage is locked',
  async (mode, width) => {
    const { ply } = mountVisit(mode, width);
    expect(screen.queryByTestId('board-moves')).toBeNull();
    await screen.findByTestId('space-board-moves');
    press('space-board-moves');
    press('game-session-review-move-1');
    expect(ply()).toBe(1);
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    flush();
    expect(ply()).toBe(2);
    press('game-session-back-to-live');
    expect(screen.getByTestId('space-board-moves')).toBeTruthy();
  }
);

test.each(PLACES)(
  'a %s player at %i px whose stage locks while looking back can still return to the game',
  (mode, width) => {
    const { ply, lock } = mountVisit(mode, width);
    lock(false);
    expect(screen.queryByTestId('space-board-moves')).toBeNull();
    press('board-moves');
    press('game-session-review-move-1');
    lock(true);
    expect(ply()).toBe(1);
    press('game-session-back-to-live');
    expect(screen.queryByTestId('board-moves')).toBeNull();
    lock(false);
    expect(screen.getByTestId('board-moves')).toBeTruthy();
    expect(screen.queryByTestId('space-board-moves')).toBeNull();
  }
);
