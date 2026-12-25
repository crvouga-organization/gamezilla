import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import {
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@pkgs/chess-board-core-shared-ts/probe';
import type { BoardMotionEnvironment } from '@pkgs/chess-board-root-shared-ts/board-motion';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { AudioPlaybackProvider } from '@pkgs/sounds-client-ts/solid';
import { GameCuePortProvider } from '@pkgs/turn-game-client-ts/game-cue-port';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { createSignal, flush } from 'solid-js';
import { BoardMotionProvider } from '../src/board-motion-context';
import { ChessBoard } from '../src/chess-board';
import styles from '../src/chess-board/chess-board.module.css';
import { BOARD_PX, centerOf, noopAudio } from './board-fixture';

const TEST_ID = 'painted-chess-board';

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

function staticMotion(): BoardMotionEnvironment {
  return {
    animate: () => ({
      cancel: () => undefined,
      onFinish: () => undefined,
    }),
    prefersReducedMotion: () => false,
    lowEnd: false,
    hidden: () => false,
    paintedTransform: (el) => el.style.transform,
  };
}

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
});

function createPointerHelpers(host: HTMLElement) {
  const dispatch = (
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    at: { readonly x: number; readonly y: number }
  ) => {
    host.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: type === 'pointermove' ? -1 : 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: at.x,
        clientY: at.y,
      })
    );
  };
  const tap = (square: Parameters<typeof centerOf>[0]) => {
    const at = centerOf(square);
    dispatch('pointerdown', at);
    dispatch('pointerup', at);
    flush();
  };
  return { dispatch, tap };
}

function squaresLayerOf(host: HTMLElement): readonly string[] {
  const node = host.querySelector(
    `[data-testid="${chessBoardLayerTestId(TEST_ID, 'squares')}"]`
  );
  return parseChessBoardPaint(node?.textContent ?? '');
}

type BoardOptions = { readonly synchronized?: boolean; readonly fen?: string };

function mountPaintedBoard(options: BoardOptions = {}) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const [parent, setParent] = createSignal<{
    revision: number;
    focus: string | null;
  }>({ revision: 0, focus: null });
  const moves: string[] = [];
  const view = renderWithI18n(() => (
    <ClockProvider
      clock={clock}
      timers={timers}
      frame={options.synchronized === false ? undefined : screen.port}
    >
      <ThemeProvider>
        <AudioPlaybackProvider value={noopAudio()}>
          <BoardMotionProvider value={staticMotion()}>
            <GameCuePortProvider
              port={{ play: () => undefined, feel: () => undefined }}
            >
              <ChessBoard
                size={BOARD_PX}
                fen={options.fen}
                fenSyncKey={parent().revision}
                onSelectionChange={(focus) => {
                  setParent((state) => ({ ...state, focus }));
                }}
                dataSet={{ testid: TEST_ID }}
                onMove={(move) => moves.push(`${move.from}${move.to}`)}
              />
            </GameCuePortProvider>
          </BoardMotionProvider>
        </AudioPlaybackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  cleanups.push(view.unmount);
  const host = view.container.querySelector<HTMLElement>(
    `[data-testid="${TEST_ID}"]`
  );
  if (host === null) throw new Error('board did not mount');
  const rect = new DOMRect(0, 0, BOARD_PX, BOARD_PX);
  host.getBoundingClientRect = () => rect;

  return {
    host,
    moves,
    ...createPointerHelpers(host),
    paintThenRun: () => {
      screen.paint();
      clock.advance(0);
      flush();
    },
    squaresLayer: () => squaresLayerOf(host),
    bumpSyncKey: () => {
      setParent((state) => ({ ...state, revision: state.revision + 1 }));
      flush();
    },
  };
}

// regression: chess-move-notified-parent-before-painting
test('a chess move paints on the board before notifying the parent', () => {
  const board = mountPaintedBoard();

  board.tap('e2');
  board.tap('e4');

  expect(board.host.querySelector('[data-piece-square="e4"]')).not.toBeNull();
  expect(board.host.querySelector('[data-piece-square="e2"]')).toBeNull();
  expect(board.squaresLayer()).toContain('last-move@e4');
  expect(board.moves).toEqual([]);

  board.paintThenRun();

  expect(board.moves).toEqual(['e2e4']);
});

test('clearing selection after a castle preserves the move queued for its parent', () => {
  const board = mountPaintedBoard({
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
  });
  board.tap('e1');
  board.tap('g1');
  expect(board.moves).toEqual([]);
  board.paintThenRun();
  expect(board.moves).toEqual(['e1g1']);
});

test('two quick moves before paint are delivered to the parent in order', () => {
  const board = mountPaintedBoard();

  board.tap('e2');
  board.tap('e4');
  board.tap('e7');
  board.tap('e5');

  expect(board.moves).toEqual([]);

  board.paintThenRun();

  expect(board.moves).toEqual(['e2e4', 'e7e5']);
});

test('an external position reset before paint cancels the pending parent move', () => {
  const board = mountPaintedBoard();

  board.tap('e2');
  board.tap('e4');
  expect(board.moves).toEqual([]);

  board.bumpSyncKey();
  board.paintThenRun();

  expect(board.moves).toEqual([]);
});

test('a tap on a piece skips the grabbing cursor class until the pointer drags', () => {
  const board = mountPaintedBoard();
  const dragClass = styles['dragActive'] ?? '';

  board.dispatch('pointerdown', centerOf('e2'));
  expect(board.host.classList.contains(dragClass)).toBe(false);

  board.dispatch('pointermove', centerOf('e4'));
  expect(board.host.classList.contains(dragClass)).toBe(true);

  board.dispatch('pointerup', centerOf('e4'));
  expect(board.host.classList.contains(dragClass)).toBe(false);
});

test('onMove runs immediately where no frame port is synchronized with paint', () => {
  const board = mountPaintedBoard({ synchronized: false });

  board.tap('e2');
  board.tap('e4');

  expect(board.moves).toEqual(['e2e4']);
});
