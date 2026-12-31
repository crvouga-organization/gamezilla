import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import type { BoardMotionEnvironment } from '@product/chess-board-shared/board-motion';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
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

type BoardOptions = {
  readonly synchronized?: boolean;
  readonly fen?: string;
  readonly waiting?: boolean;
};

function paintedHost(container: HTMLElement) {
  const host = container.querySelector<HTMLElement>(
    `[data-testid="${TEST_ID}"]`
  );
  if (host === null) throw new Error('board did not mount');
  const rect = new DOMRect(0, 0, BOARD_PX, BOARD_PX);
  host.getBoundingClientRect = () => rect;
  return host;
}

function mountPaintedBoard(options: BoardOptions = {}) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const [fen, setFen] = createSignal(options.fen);
  const [active, setActive] = createSignal(true);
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
                fen={fen()}
                interactive={active()}
                premoves={options.waiting && active() ? 'white' : false}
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
  const host = paintedHost(view.container);

  return {
    host,
    moves,
    setFen,
    setActive,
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

const WAITING = '4k1n1/4p3/8/8/8/8/3P3r/4K1N1 b - - 0 1';
const REPLY = '4k1n1/8/8/4p3/8/8/3P3r/4K1N1 w - - 0 2';

function queuedBoard() {
  const board = mountPaintedBoard({ fen: WAITING, waiting: true });
  board.tap('d2');
  board.tap('d4');
  expect(board.moves).toEqual([]);
  return board;
}

test('the legal premove reaches the ordinary callback before the first paint and only once', () => {
  const board = queuedBoard();
  board.setFen(REPLY);
  flush();
  expect(board.moves).toEqual(['d2d4']);
  board.paintThenRun();
  expect(board.moves).toEqual(['d2d4']);
});

test('a captured premove source cancels the line without playing its next move', () => {
  const board = queuedBoard();
  board.tap('g1');
  board.tap('f3');
  board.setFen('4k1n1/4p3/8/8/8/8/3r4/4K1N1 w - - 0 2');
  flush();
  board.paintThenRun();
  expect(board.moves).toEqual([]);
  expect(board.host.textContent).not.toContain('premove-ghost');
});

test('a timeout removes the preview and a late position cannot execute it', () => {
  const board = queuedBoard();
  expect(board.host.textContent).toContain('premove-ghost');
  board.setActive(false);
  flush();
  expect(board.host.textContent).not.toContain('premove-ghost');
  board.setFen(REPLY);
  board.paintThenRun();
  expect(board.moves).toEqual([]);
});

test('a check that must be answered invalidates the queued move', () => {
  const board = queuedBoard();
  board.setFen('4k1n1/4p3/8/8/8/8/3Pr3/4K1N1 w - - 0 2');
  flush();
  board.paintThenRun();
  expect(board.moves).toEqual([]);
  expect(board.host.textContent).toContain('Premove queue empty.');
});
