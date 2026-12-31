import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  BattleshipBoard,
  LOCK_ON_MS,
} from '@product/battleship-client/battleship-board';
import { encodeBattleshipPosition } from '@product/battleship-shared/battleship-position';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const FLEET =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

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

function mountBoard(options: { readonly synchronized?: boolean } = {}) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const [syncKey, setSyncKey] = createSignal(0);
  const [news, setNews] = createSignal(0);
  const positionWithNews = (): string => {
    news();
    return encodeBattleshipPosition([]);
  };
  const actions: string[] = [];
  const frame = options.synchronized === false ? undefined : screen.port;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <BattleshipBoard
          position={positionWithNews()}
          orientation="white"
          interactive={true}
          sound={false}
          syncKey={syncKey()}
          setup={FLEET}
          hand={null}
          committed={[]}
          commitment={null}
          testId="bs"
          onAction={(cell) => actions.push(cell)}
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
    clock,
    actions,
    paintThenRun,
    hearNews: () => {
      setNews((n) => n + 1);
      flush();
    },
    bumpSyncKey: () => {
      setSyncKey((k) => k + 1);
      flush();
    },
  };
}

test('firing a Battleship shot paints the firing state before committing to the room', () => {
  const board = mountBoard();
  fireEvent.click(board.view.getByTestId('bs-target-j10'));
  board.clock.advance(LOCK_ON_MS);
  flush();

  expect(board.actions).toEqual([]);
  expect(board.view.getByTestId('bs-firing').textContent).toContain(
    'Firing at J10'
  );

  board.paintThenRun();
  expect(board.actions).toEqual(['j10']);
});

// regression: a-shot-was-lost-when-news-came-before-its-frame
test('news that changes nothing on the board does not lose a shot that waits for its frame', () => {
  const board = mountBoard();
  fireEvent.click(board.view.getByTestId('bs-target-j10'));
  board.clock.advance(LOCK_ON_MS / 2);
  board.hearNews();
  board.clock.advance(LOCK_ON_MS / 2);
  flush();
  board.hearNews();

  board.paintThenRun();
  expect(board.actions).toEqual(['j10']);
});

test('advancing syncKey before paint cancels a pending Battleship shot commit', () => {
  const board = mountBoard();
  fireEvent.click(board.view.getByTestId('bs-target-j10'));
  board.clock.advance(LOCK_ON_MS);
  flush();

  expect(board.actions).toEqual([]);
  board.bumpSyncKey();
  board.paintThenRun();
  expect(board.actions).toEqual([]);
});

test('Battleship commits at once where no frame port is synchronized with paint', () => {
  const board = mountBoard({ synchronized: false });
  fireEvent.click(board.view.getByTestId('bs-target-j10'));
  board.clock.advance(LOCK_ON_MS);
  flush();

  expect(board.actions).toEqual(['j10']);
});
