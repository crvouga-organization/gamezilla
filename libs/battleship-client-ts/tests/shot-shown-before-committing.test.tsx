import { afterEach, expect, test } from 'bun:test';
import {
  BattleshipBoard,
  LOCK_ON_MS,
} from '@libs/battleship-client-ts/battleship-board';
import { encodeBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { byTestId } from './render';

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

function mountBoard(
  options: { readonly position?: string; readonly synchronized?: boolean } = {}
) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const [position] = createSignal(
    options.position ?? encodeBattleshipPosition([], 'salvo')
  );
  const [syncKey, setSyncKey] = createSignal(0);
  const actions: string[] = [];
  const frame = options.synchronized === false ? undefined : screen.port;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext scope="task" viewport={{ width: 390, height: 844 }}>
        <BattleshipBoard
          position={position()}
          orientation="white"
          interactive={true}
          sound={false}
          syncKey={syncKey()}
          setup={FLEET}
          hand={null}
          committed={[]}
          commitment={null}
          testId="board"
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
    clock,
    actions,
    paintThenRun,
    bumpSyncKey: () => {
      setSyncKey((key) => key + 1);
      flush();
    },
  };
}

test('firing a Battleship salvo paints the firing state before committing to the room', () => {
  const board = mountBoard();
  for (const cell of ['f2', 'g2', 'h2', 'i2', 'j2'])
    fireEvent.click(byTestId(`board-target-${cell}`));
  flush();

  fireEvent.click(byTestId('board-salvo-fire'));
  flush();

  expect(byTestId('board-salvo-fire').hasAttribute('disabled')).toBe(true);
  expect(board.actions).toEqual([]);

  board.paintThenRun();

  expect(board.actions).toEqual(['salvo/f2+g2+h2+i2+j2']);
});

test('advancing syncKey before paint cancels an uncommitted Battleship shot', () => {
  const board = mountBoard({ position: encodeBattleshipPosition([]) });
  fireEvent.click(byTestId('board-target-j10'));
  board.clock.advance(LOCK_ON_MS);
  flush();

  expect(byTestId('board-firing').textContent).toContain('Firing at J10');
  expect(board.actions).toEqual([]);

  board.bumpSyncKey();
  board.paintThenRun();

  expect(board.actions).toEqual([]);
});

test('Battleship commits at once where no frame port is synchronized with paint', () => {
  const board = mountBoard({ synchronized: false });
  for (const cell of ['f2', 'g2', 'h2', 'i2', 'j2'])
    fireEvent.click(byTestId(`board-target-${cell}`));
  flush();

  fireEvent.click(byTestId('board-salvo-fire'));
  flush();

  expect(board.actions).toEqual(['salvo/f2+g2+h2+i2+j2']);
});
