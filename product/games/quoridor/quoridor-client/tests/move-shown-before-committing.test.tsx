import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { QuoridorBoard } from '@product/quoridor-client/quoridor-board';
import {
  encodeQuoridor,
  newQuoridor,
  playQuoridor,
} from '@product/quoridor-shared/quoridor';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

const START = encodeQuoridor(newQuoridor('classic'));
const AFTER_E2 = encodeQuoridor(
  present(playQuoridor(newQuoridor('classic'), 'e2'), 'the first move')
);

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
  const [position, setPosition] = createSignal(START);
  const [syncKey, setSyncKey] = createSignal(0);
  const [news, setNews] = createSignal(0);
  const positionWithNews = (): string => {
    news();
    return position();
  };
  const actions: string[] = [];
  const frame = options.synchronized === false ? undefined : screen.port;
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext scope="content">
        <QuoridorBoard
          position={positionWithNews()}
          interactive={true}
          testId="board"
          orientation="white"
          sound={false}
          syncKey={syncKey()}
          setup={null}
          hand={null}
          commitment={null}
          committed={[]}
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
    square: (id: string) => view.getByTestId(`board-action-${id}`),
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

test('a tapped Quoridor square paints the moved pawn before committing to the room', () => {
  const board = mountBoard();

  expect(board.square('e1').getAttribute('data-identity')).toBe('one');
  expect(board.square('e2').getAttribute('data-identity')).toBeNull();

  fireEvent.click(board.square('e2'));
  flush();

  expect(board.square('e2').getAttribute('data-identity')).toBe('one');
  expect(board.square('e1').getAttribute('data-identity')).toBeNull();
  expect(board.actions).toEqual([]);

  board.paintThenRun();

  expect(board.actions).toEqual(['e2']);
});

// regression: the-own-pawn-stopped-arriving-after-one-frame
test('the moved pawn keeps arriving after its move was sent', () => {
  const board = mountBoard();

  fireEvent.click(board.square('e2'));
  flush();
  expect(board.square('e2').getAttribute('data-arriving')).toBe('pawn');

  board.paintThenRun();
  expect(board.actions).toEqual(['e2']);
  board.setPosition(AFTER_E2);

  expect(board.square('e2').getAttribute('data-identity')).toBe('one');
  expect(board.square('e2').getAttribute('data-arriving')).toBe('pawn');
});

// regression: a-move-was-lost-when-news-came-before-its-frame
test('news that changes nothing on the board does not lose a move that waits for its frame', () => {
  const board = mountBoard();

  fireEvent.click(board.square('e2'));
  flush();
  board.hearNews();
  expect(board.square('e2').getAttribute('data-identity')).toBe('one');

  board.paintThenRun();
  expect(board.actions).toEqual(['e2']);
});

test('a rejected Quoridor move clears the optimistic pawn when syncKey advances', () => {
  const board = mountBoard();

  fireEvent.click(board.square('e2'));
  flush();
  expect(board.square('e2').getAttribute('data-identity')).toBe('one');

  board.paintThenRun();
  expect(board.actions).toEqual(['e2']);

  board.bumpSyncKey();
  expect(board.square('e2').getAttribute('data-identity')).toBeNull();
  expect(board.square('e1').getAttribute('data-identity')).toBe('one');
});

test('Quoridor commits at once where no frame port is synchronized with paint', () => {
  const board = mountBoard({ synchronized: false });

  fireEvent.click(board.square('e2'));
  flush();

  expect(board.actions).toEqual(['e2']);
});
