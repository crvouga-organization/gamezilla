import { expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { QuoridorBoard } from '@product/quoridor-client/quoridor-board';
import {
  encodeQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import { createSignal, flush } from 'solid-js';

const POSITION = encodeQuoridor(replayQuoridor('classic', ['e2', 'e8', 'e3h']));

// regression: quoridor-tools-stay-after-resigning
test('a game that ends by a resignation puts the pawn and wall choice away and waits for nobody', () => {
  const [over, setOver] = createSignal(false);
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        <QuoridorBoard
          position={POSITION}
          syncKey={0}
          orientation="white"
          viewer="white"
          interactive={false}
          finalPosition={over() ? POSITION : undefined}
          sound={false}
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          testId="table"
          onAction={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const message = () => view.getByTestId('table-wall-status').textContent;
  expect(view.getByTestId('table-turn-move')).toBeInTheDocument();
  expect(message()).toContain('Waiting for');
  setOver(true);
  flush();
  expect(view.queryByTestId('table-turn-move')).toBeNull();
  expect(view.queryByTestId('table-turn-wall')).toBeNull();
  expect(message()).toBe(
    'Game finished. Choose a move in the moves list to see the board at that point.'
  );
  expect(view.getByTestId('compare-routes')).toBeInTheDocument();
});

// regression: quoridor-routes-slide-after-resigning
test('Routes is drawn anew where it belongs when a resignation takes the tools beside it away', () => {
  const [over, setOver] = createSignal(false);
  const [waiting, setWaiting] = createSignal(false);
  const { clock, timers } = createHarnessClock();
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content">
        <QuoridorBoard
          position={POSITION}
          syncKey={0}
          orientation="white"
          viewer="white"
          interactive={!waiting()}
          finalPosition={over() ? POSITION : undefined}
          sound={false}
          setup={null}
          hand={null}
          committed={[]}
          commitment={null}
          testId="table"
          onAction={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const during = view.getByTestId('compare-routes');
  setWaiting(true);
  flush();
  expect(view.getByTestId('compare-routes')).toBe(during);
  setOver(true);
  flush();
  expect(view.queryByTestId('table-turn-move')).toBeNull();
  expect(view.getByTestId('compare-routes')).not.toBe(during);
});
