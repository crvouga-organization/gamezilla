import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { IdProvider } from '@platform/uuid-client/solid';
import { VisitSession } from '@product/space-ui-client/testing';
import { WordTilesBoard } from '@product/word-tiles-client/word-tiles-board';
import {
  encodePosition,
  newPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const START = encodePosition(newPosition(2, 'enable1.90ef7a729517'));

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
    return START;
  };
  const actions: string[] = [];
  const frame = options.synchronized === false ? undefined : screen.port;
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <IdProvider createId={() => 'id'} random={() => 0.5}>
        <TaskContext>
          <VisitSession access="active">
            <WordTilesBoard
              position={positionWithNews()}
              orientation="white"
              interactive={true}
              sound={false}
              syncKey={syncKey()}
              testId="wt"
              setup={null}
              hand="11,0,82,98,25,77,69"
              committed={[]}
              commitment={null}
              onAction={(action) => actions.push(action)}
            />
          </VisitSession>
        </TaskContext>
      </IdProvider>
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

test('passing a Word Tiles turn paints the closed menu and disabled controls before committing', () => {
  const board = mountBoard();
  fireEvent.click(board.view.getByTestId('wt-more'));
  fireEvent.click(board.view.getByTestId('wt-pass'));
  flush();

  expect(board.actions).toEqual([]);
  expect(board.view.getByTestId('wt-more').getAttribute('aria-expanded')).toBe(
    'false'
  );

  board.paintThenRun();
  expect(board.actions).toEqual(['pass']);
});

// regression: a-turn-was-lost-when-news-came-before-its-frame
test('news that changes nothing on the board does not lose a turn that waits for its frame', () => {
  const board = mountBoard();
  fireEvent.click(board.view.getByTestId('wt-more'));
  fireEvent.click(board.view.getByTestId('wt-pass'));
  flush();
  board.hearNews();

  board.paintThenRun();
  expect(board.actions).toEqual(['pass']);
});

test('playing a Word Tiles word paints before committing and cancels if syncKey advances first', () => {
  const board = mountBoard();
  for (const [tile, cell] of [
    ['11', 'g8'],
    ['0', 'h8'],
    ['82', 'i8'],
  ] as const) {
    fireEvent.click(board.view.getByTestId(`wt-rack-${tile}`));
    fireEvent.click(board.view.getByTestId(`wt-cell-${cell}`));
  }
  fireEvent.click(board.view.getByTestId('wt-submit'));
  flush();

  expect(board.actions).toEqual([]);
  expect(board.view.getByTestId('wt-submit').hasAttribute('disabled')).toBe(
    true
  );

  board.bumpSyncKey();
  board.paintThenRun();
  expect(board.actions).toEqual([]);
});

test('Word Tiles commits at once where no frame port is synchronized with paint', () => {
  const board = mountBoard({ synchronized: false });
  fireEvent.click(board.view.getByTestId('wt-more'));
  fireEvent.click(board.view.getByTestId('wt-pass'));
  flush();

  expect(board.actions).toEqual(['pass']);
});
