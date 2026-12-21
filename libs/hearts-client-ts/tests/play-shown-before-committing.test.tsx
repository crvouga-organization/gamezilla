import { afterEach, expect, test } from 'bun:test';
import { HeartsBoard } from '@libs/hearts-client-ts/hearts-board';
import { encodeHearts } from '@libs/hearts-shared-ts/hearts-position';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId } from './render';

const CLUBS = '2C3C4C5C6C7C8C9CTCJCQCKCAC';
const HOLD_START = encodeHearts({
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
  const [position, setPosition] = createSignal(options.position ?? HOLD_START);
  const [syncKey, setSyncKey] = createSignal(0);
  const actions: string[] = [];
  const frame = options.synchronized === false ? undefined : screen.port;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <HeartsBoard
          position={position()}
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
    actions,
    paintThenRun,
    setPosition: (next: string) => {
      setPosition(next);
      flush();
    },
    bumpSyncKey: () => {
      setSyncKey((key) => key + 1);
      flush();
    },
    unmount: view.unmount,
  };
}

test('a tapped Hearts card paints onto the table and leaves the hand before committing', () => {
  const board = mountBoard();

  expect(
    document.querySelector('[data-testid="hearts-card-2C"]')
  ).not.toBeNull();
  expect(byTestId('hearts-seat-white').textContent).toContain('13 cards');

  fireEvent.click(byTestId('hearts-card-2C'));
  flush();

  expect(document.querySelector('[data-testid="hearts-card-2C"]')).toBeNull();
  expect(byTestId('hearts-seat-white').textContent).toContain('12 cards');
  expect(board.actions).toEqual([]);

  board.paintThenRun();

  expect(board.actions).toEqual(['2C']);
});

test('a rejected Hearts play restores the card when syncKey advances before paint', () => {
  const board = mountBoard();

  fireEvent.click(byTestId('hearts-card-2C'));
  flush();
  expect(document.querySelector('[data-testid="hearts-card-2C"]')).toBeNull();

  board.bumpSyncKey();
  expect(
    document.querySelector('[data-testid="hearts-card-2C"]')
  ).not.toBeNull();

  board.paintThenRun();
  expect(board.actions).toEqual([]);
});

test('passing three Hearts cards paints the passing state before committing', () => {
  const board = mountBoard({ position: heartsRules.initial() });

  for (const card of ['AC', 'KC', 'QC'])
    fireEvent.click(byTestId(`hearts-card-${card}`));
  flush();

  fireEvent.click(byTestId('hearts-pass'));
  flush();

  expect(byTestId('hearts-center').textContent).toContain(
    'Passing your cards…'
  );
  expect(board.actions).toEqual([]);

  board.paintThenRun();
  expect(board.actions).toEqual(['QCKCAC']);
});

test('Hearts commits at once where no frame port is synchronized with paint', () => {
  const board = mountBoard({ synchronized: false });

  fireEvent.click(byTestId('hearts-card-2C'));
  flush();

  expect(board.actions).toEqual(['2C']);
});
