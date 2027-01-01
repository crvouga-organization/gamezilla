import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SurfaceStackProvider } from '@platform/ui-client/surface-stack';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { RelayView } from '@product/sokoban-client/sokoban-relay.example';
import { preloadRoomPuzzles } from '@product/sokoban-client/sokoban-room-puzzles';
import {
  type RelayAction,
  type RelayRun,
  roomRelay,
} from '@product/sokoban-shared/relay-room';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

async function room() {
  await preloadRoomPuzzles();
  const time = createHarnessClock();
  const first = roomRelay({});
  const [run, setRun] = createSignal<RelayRun>({
    ...first,
    revision: 4,
    players: ['alex', 'bea'],
    frame: { ...first.frame, moves: 1 },
    history: [first.frame],
    checkpoint: first.frame,
  });
  const sent: RelayAction[] = [];
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <SurfaceStackProvider>
          <RelayView
            run={run()}
            identity="alex"
            disabled={false}
            repeat={false}
            tap
            send={(action) => sent.push(action)}
          />
        </SurfaceStackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  flush();
  return { sent, run, setRun };
}

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
  flush();
}

test('a new room revision invalidates a pending shared restart', async () => {
  const { sent, run, setRun } = await room();
  const before = run();
  press('Restart');
  expect(screen.getByText('Restart for everyone?')).toBeVisible();
  press('Keep playing');
  expect(sent).toEqual([]);
  expect(run()).toEqual(before);
  press('Restart');
  setRun({ ...before, revision: before.revision + 1 });
  flush();
  expect(screen.queryByRole('button', { name: 'Restart puzzle' })).toBeNull();
  expect(sent).toEqual([]);
  press('Restart');
  press('Restart puzzle');
  expect(sent).toEqual([{ type: 'reset' }]);
});
