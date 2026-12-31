import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import type { Square } from '@product/chess-board-core-shared/types';
import { createSignal, flush } from 'solid-js';
import { ChessPosition } from '../src/position';
import { BOARD_PX, centerOf, noopAudio } from './board-fixture';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const WHITE_WENT = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const BLACK_WENT =
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
const ID = 'seat-behind-a-condition';
const LOOK = {
  coordinates: () => false,
  lastMove: () => false,
  legalMoves: () => true,
  autoQueen: () => true,
  animation: () => 'off',
};

function tapping(host: HTMLElement) {
  const send = (type: string, square: Square, buttons: number) => {
    const { x, y } = centerOf(square);
    host.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        buttons,
        clientX: x,
        clientY: y,
      })
    );
    flush();
  };
  return (square: Square) => {
    send('pointerdown', square, 1);
    send('pointerup', square, 0);
  };
}

function mountMatch(start: string) {
  const { clock, timers } = createHarnessClock();
  const moves: string[] = [];
  const picked: (Square | null)[] = [];
  const [live, setLive] = createSignal<{
    readonly side: 'white' | 'nobody';
    readonly fen: string;
    readonly revision: number;
  }>({ side: 'white', fen: start, revision: 0 });
  const heard = {
    move: (move: { readonly from: Square; readonly to: Square }) => {
      moves.push(move.from + move.to);
    },
    pick: (square: Square | null) => {
      picked.push(square);
    },
  };
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        <AudioPlaybackProvider value={noopAudio()}>
          <ChessPosition
            activity="match"
            testId={ID}
            fen={live().fen}
            fenSyncKey={live().revision}
            orientation="white"
            preferences={LOOK}
            player={live().side === 'white' ? sideOf(live()) : undefined}
            interactive={live().fen.split(' ')[1] === 'w'}
            silent={false}
            onSelectionChange={live().fen === '' ? undefined : heard.pick}
            onMove={heard.move}
          />
        </AudioPlaybackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  const host = view.getByTestId(ID);
  host.getBoundingClientRect = () => new DOMRect(0, 0, BOARD_PX, BOARD_PX);
  host.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
  return {
    close: view.unmount,
    tap: tapping(host),
    moves,
    picked,
    see: (next: Partial<ReturnType<typeof live>>) => {
      setLive((now) => ({ ...now, ...next, revision: now.revision + 1 }));
      flush();
    },
    pieces: () =>
      parseChessBoardPaint(
        view.queryByTestId(chessBoardLayerTestId(ID, 'pieces'))?.textContent ??
          null
      ).length,
  };
}

function sideOf({ side }: { readonly side: 'white' | 'nobody' }) {
  return side === 'white' ? 'white' : undefined;
}

// regression: leaving-a-seat-with-a-piece-picked-up-closed-the-game
test('leaving a seat while a piece is picked up keeps the game open and the piece picked up', () => {
  const board = mountMatch(START);
  try {
    board.tap('e2');
    expect(board.picked.at(-1)).toBe('e2');
    board.see({ side: 'nobody' });
    expect(board.picked.at(-1)).toBe('e2');
    expect(board.pieces()).toBe(32);
    board.tap('e4');
    expect(board.moves).toEqual(['e2e4']);
  } finally {
    board.close();
  }
});

const chess960 = (fen: string) => `${fen.replace('KQkq', 'HAha')} 960:518`;

test.each([
  ['standard chess', WHITE_WENT, BLACK_WENT],
  ['Chess960', chess960(WHITE_WENT), chess960(BLACK_WENT)],
])(
  'a move prepared during the turn of the other side is played as soon as it may be in %s',
  (_, theirTurn, myTurn) => {
    const board = mountMatch(theirTurn);
    try {
      board.tap('g1');
      board.tap('f3');
      expect(board.moves).toEqual([]);
      board.see({ fen: myTurn });
      expect(board.moves).toEqual(['g1f3']);
    } finally {
      board.close();
    }
  }
);
