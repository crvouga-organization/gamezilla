import { afterEach, expect, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { ConnectFourBoard } from '@product/connect-four-client/connect-four-board';
import {
  encodeConnectFour,
  newConnectFour,
} from '@product/connect-four-shared/connect-four';
import { createSignal, flush } from 'solid-js';
import { renderOnDevice, settled } from './render';

const EMPTY = encodeConnectFour(newConnectFour());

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

async function mountPaintedBoard(
  options: { readonly synchronized?: boolean } = {}
) {
  const { clock, timers } = createHarnessClock();
  const screen = paintedScreen();
  const [position, setPosition] = createSignal(EMPTY);
  const [syncKey, setSyncKey] = createSignal(0);
  const [news, setNews] = createSignal(0);
  const positionWithNews = (): string => {
    news();
    return position();
  };
  const [pop, setPop] = createSignal(false);
  const drops: number[] = [];
  const pops: number[] = [];
  const view = renderOnDevice({}, () => (
    <ClockProvider
      clock={clock}
      timers={timers}
      frame={options.synchronized === false ? undefined : screen.port}
    >
      <ConnectFourBoard
        position={positionWithNews()}
        syncKey={syncKey()}
        popMode={pop()}
        interactive={true}
        testId="board"
        onDrop={(column, remove) => (remove ? pops : drops).push(column)}
      />
    </ClockProvider>
  ));
  cleanups.push(view.unmount);
  await settled();

  const paintThenRun = () => {
    screen.paint();
    clock.advance(0);
    flush();
  };

  return {
    view,
    drops,
    pops,
    setPop,
    paintThenRun,
    column: (n: number) => view.getByTestId(`board-column-${n}`),
    cell: (index: number) => view.getByTestId(`board-cell-${index}`),
    setPosition: (next: string) => {
      setPosition(next);
      flush();
    },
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

// regression: connect-four-drop-committed-before-painting
test('a tapped Connect Four column paints the dropped disc before committing', async () => {
  const board = await mountPaintedBoard();

  board.column(5).click();
  flush();

  expect(board.cell(4).getAttribute('data-disc')).toBe('1');
  expect(board.cell(4).getAttribute('data-last')).toBe('true');
  expect(board.drops).toEqual([]);

  board.column(4).click();
  flush();

  board.paintThenRun();

  expect(board.drops).toEqual([4]);
});

// regression: a-drop-was-lost-when-news-came-before-its-frame
test('news that changes nothing on the board does not lose a drop that waits for its frame', async () => {
  const board = await mountPaintedBoard();

  board.column(5).click();
  flush();
  board.hearNews();
  expect(board.cell(4).getAttribute('data-disc')).toBe('1');

  board.paintThenRun();
  expect(board.drops).toEqual([4]);
});

test('a rejected Connect Four drop clears the optimistic disc when syncKey advances', async () => {
  const board = await mountPaintedBoard();

  board.column(5).click();
  flush();
  expect(board.cell(4).getAttribute('data-disc')).toBe('1');

  board.paintThenRun();
  expect(board.drops).toEqual([4]);

  board.bumpSyncKey();
  expect(board.cell(4).getAttribute('data-disc')).toBe('0');
});

test('a pop stays a pop through paint and revisiting its starting position restores the disc', async () => {
  const board = await mountPaintedBoard();
  const before = 'c4:2:p71:0,1';
  board.setPosition(before);
  board.setPop(true);
  flush();
  board.column(1).click();
  flush();
  expect(board.cell(0)).toHaveAttribute('data-disc', '0');
  expect(board.pops).toEqual([]);
  board.setPop(false);
  flush();
  board.paintThenRun();
  expect(board.pops).toEqual([0]);
  expect(board.drops).toEqual([]);
  board.setPosition('c4:2:p71:0,1,p0');
  board.setPosition(before);
  expect(board.cell(0)).toHaveAttribute('data-disc', '1');
});

test('Connect Four drops at once where no frame port is synchronized with paint', async () => {
  const board = await mountPaintedBoard({ synchronized: false });

  board.column(5).click();
  flush();

  expect(board.drops).toEqual([4]);
});

test('a rack without a poppable bottom disc plays the drop offered by the column', async () => {
  const board = await mountPaintedBoard();
  board.setPosition('c4:2:p71:0');
  board.setPop(true);
  flush();
  expect(board.column(2)).toHaveAccessibleName(/Drop/);
  board.column(2).click();
  flush();
  board.paintThenRun();
  expect(board.drops).toEqual([1]);
  expect(board.pops).toEqual([]);
});
