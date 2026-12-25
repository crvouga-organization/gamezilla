import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { HeartsBoard } from '@product/hearts-client/hearts-board';
import { encodeHearts } from '@product/hearts-shared/hearts-position';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const CLUBS = '2C3C4C5C6C7C8C9CTCJCQCKCAC';
const PLAY_START = encodeHearts({
  deal: 4,
  phase: 'play',
  scores: [10, 20, 30, 40],
  lead: 0,
  plays: [],
  last: [0, 0, 0, 0],
});

function paintedScreen() {
  const waiting = new Map<number, (at: number) => void>();
  let requested = 0;
  const port: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => {
      requested += 1;
      waiting.set(requested, callback);
      return requested;
    },
    cancel: (handle) => {
      waiting.delete(handle);
    },
  };
  return {
    port,
    paint: (): void => {
      const due = [...waiting.values()];
      waiting.clear();
      for (const callback of due) callback(0);
    },
  };
}

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
});

function mountBoard(
  options: { readonly position?: string; readonly synchronized?: boolean } = {}
) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const [syncKey, setSyncKey] = createSignal(0);
  const actions: string[] = [];
  const frame = options.synchronized === false ? undefined : screen.port;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <HeartsBoard
          position={options.position ?? heartsRules.initial()}
          orientation="white"
          interactive={true}
          sound={false}
          syncKey={syncKey()}
          setup={null}
          hand={CLUBS}
          committed={[]}
          commitment={null}
          testId="hearts"
          onAction={(action) => actions.push(action)}
        />
      </TaskContext>
    </ClockProvider>
  ));
  cleanups.push(view.unmount);
  flush();

  const paintThenRun = () => {
    screen.paint();
    clock.advance(0);
    flush();
  };

  return {
    view,
    actions,
    paintThenRun,
    bumpSyncKey: () => {
      setSyncKey((k) => k + 1);
      flush();
    },
  };
}

test('passing three Hearts cards paints the sending state before committing to the room', () => {
  const board = mountBoard();
  fireEvent.click(board.view.getByTestId('hearts-card-2C'));
  fireEvent.click(board.view.getByTestId('hearts-card-3C'));
  fireEvent.click(board.view.getByTestId('hearts-card-4C'));
  fireEvent.click(board.view.getByTestId('hearts-pass'));
  flush();

  expect(board.actions).toEqual([]);
  expect(board.view.getByTestId('hearts-pass').textContent).toContain(
    'Passing your cards'
  );

  board.paintThenRun();
  expect(board.actions).toEqual(['2C3C4C']);
});

test('playing a Hearts card locks the hand and paints before committing', () => {
  const board = mountBoard({ position: PLAY_START });
  fireEvent.click(board.view.getByTestId('hearts-card-2C'));
  flush();

  expect(board.actions).toEqual([]);
  expect(
    board.view.getByTestId('hearts-card-3C').getAttribute('aria-disabled')
  ).toBe('true');

  board.paintThenRun();
  expect(board.actions).toEqual(['2C']);
});

test('Hearts commits at once where no frame port is synchronized with paint', () => {
  const board = mountBoard({ position: PLAY_START, synchronized: false });
  fireEvent.click(board.view.getByTestId('hearts-card-2C'));
  flush();

  expect(board.actions).toEqual(['2C']);
});
