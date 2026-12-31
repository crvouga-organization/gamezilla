import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { AudioPlaybackProvider } from '@platform/sounds-client/contexts';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  type ChessBoardLayer,
  chessBoardLayerTestId,
  parseChessBoardPaint,
} from '@product/chess-board-core-shared/probe';
import type { Square } from '@product/chess-board-core-shared/types';
import { createSignal, flush } from 'solid-js';
import { ChessPosition, type StudyMark } from '../src/position';
import { BOARD_PX, centerOf, noopAudio } from './board-fixture';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const id = 'study-gestures';
const look = {
  coordinates: () => false,
  lastMove: () => false,
  legalMoves: () => false,
  autoQueen: () => false,
  animation: () => 'off',
};

function pointer(host: HTMLElement) {
  return (type: string, square: Square, options: PointerEventInit = {}) => {
    const { x, y } = centerOf(square);
    host.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: 2,
        buttons: type === 'pointerup' ? 0 : 2,
        clientX: x,
        clientY: y,
        ...options,
      })
    );
    flush();
  };
}

function mount(practiceVariant?: boolean) {
  const { clock, timers } = createHarnessClock();
  const edits: StudyMark[] = [];
  const moves: string[] = [];
  const save = (mark: StudyMark) => edits.push(mark);
  const [owned, own] = createSignal(true);
  const [practice, train] = createSignal(practiceVariant !== undefined);
  const [fen, replace] = createSignal(START);
  const [revision, reset] = createSignal(0);
  const [marks, paint] = createSignal<readonly StudyMark[]>([]);
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <ThemeProvider>
        <AudioPlaybackProvider value={noopAudio()}>
          <ChessPosition
            activity={practice() ? 'practice' : 'study'}
            testId={id}
            fen={fen()}
            fenSyncKey={revision()}
            orientation="white"
            preferences={look}
            interactive={practiceVariant !== undefined}
            variantStudy={practiceVariant}
            candidates={[]}
            markings={marks()}
            onMark={owned() ? save : undefined}
            onMove={(move) => {
              if (!practice()) throw new Error('unexpected move');
              moves.push(move.from + move.to);
            }}
          />
        </AudioPlaybackProvider>
      </ThemeProvider>
    </ClockProvider>
  ));
  const host = view.getByTestId(id);
  host.getBoundingClientRect = () => new DOMRect(0, 0, BOARD_PX, BOARD_PX);
  host.dispatchEvent(new Event('ui-testing:element-layout'));
  flush();
  const layer = (name: ChessBoardLayer) =>
    parseChessBoardPaint(
      view.queryByTestId(chessBoardLayerTestId(id, name))?.textContent ?? null
    );
  return {
    host,
    send: pointer(host),
    edits,
    moves,
    own,
    train,
    replace,
    reset,
    paint,
    layer,
    close: view.unmount,
  };
}

test('only variant practice lets bare kings move to the hill', () => {
  for (const variant of [false, true]) {
    const { send, replace, moves, close } = mount(variant);
    try {
      replace('7k/8/8/8/8/3K4/8/8 w - - 0 1');
      flush();
      for (const square of ['d3', 'd4'] as const) {
        send('pointerdown', square, { button: 0, buttons: 1 });
        send('pointerup', square, { button: 0 });
      }
      expect(moves).toEqual(variant ? ['d3d4'] : []);
    } finally {
      close();
    }
  }
});

test('only released gestures reach the study, in the chosen color, without duplicate temporary shapes', () => {
  const { host, send, edits, layer, close } = mount();
  try {
    send('pointerdown', 'e2');
    send('pointermove', 'e4');
    expect(edits).toEqual([]);
    expect(layer('arrows')).toEqual(['arrow-preview:primary@e2-e4']);
    send('pointerup', 'e4');
    host.dispatchEvent(new MouseEvent('contextmenu'));
    send('pointerup', 'e4');
    send('pointerdown', 'b1', { shiftKey: true });
    send('pointerup', 'c3');
    send('pointerdown', 'e4', { ctrlKey: true });
    send('pointerup', 'e4');
    send('pointerdown', 'a1', { altKey: true });
    send('pointerup', 'a1');
    expect(edits).toEqual([
      { from: 'e2', to: 'e4', color: 'green' },
      { from: 'b1', to: 'c3', color: 'red' },
      { from: 'e4', to: null, color: 'yellow' },
      { from: 'a1', to: null, color: 'blue' },
    ]);
    expect(layer('arrows')).toEqual([]);
    expect(layer('shapes')).toEqual([]);
  } finally {
    close();
  }
});

test('cancel, clear, position changes and same-position resets discard unfinished edits', () => {
  const { host, send, edits, replace, reset, layer, close } = mount();
  try {
    for (const interrupt of [
      () => send('pointercancel', 'e4'),
      () => send('lostpointercapture', 'e4'),
      () =>
        host.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        ),
      () =>
        host.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        ),
      () => send('pointerup', 'e4', { clientX: -10 }),
      () => reset(1),
      () => replace(E4),
    ]) {
      send('pointerdown', 'e2');
      send('pointermove', 'e4');
      expect(layer('arrows')).toHaveLength(1);
      interrupt();
      flush();
      expect(layer('arrows')).toEqual([]);
      send('pointerup', 'e4');
      expect(edits).toEqual([]);
    }
  } finally {
    close();
  }
});

test('temporary marks stay local and switching to practice hides saved marks and blocks edits', () => {
  const { send, train, paint, own, edits, layer, close } = mount();
  try {
    own(false);
    flush();
    send('pointerdown', 'c4');
    send('pointerup', 'c4');
    expect(layer('shapes')).toEqual(['circle:primary@c4']);
    send('pointerdown', 'e2');
    own(true);
    paint([
      { from: 'a1', to: 'a2', color: 'red' },
      { from: 'b4', to: null, color: 'green' },
    ]);
    flush();
    send('pointerup', 'e4');
    expect(layer('shapes')).toEqual([]);
    expect(layer('arrows')).toEqual(['arrow:danger@a1-a2']);
    expect(layer('squares')).toContain('highlight:ring@b4');
    send('pointerdown', 'a1');
    train(true);
    flush();
    send('pointerup', 'a2');
    send('pointerdown', 'b4');
    send('pointerup', 'b4');
    expect(layer('arrows')).toEqual([]);
    expect(layer('squares')).not.toContain('highlight:ring@b4');
    expect(layer('shapes')).toEqual([]);
    expect(edits).toEqual([]);
  } finally {
    close();
  }
});
