import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { frameProps, mountFrame, record } from './frame-fixture';

afterEach(cleanup);

const moves = Array.from({ length: 120 }, (_, index) => 'Play ' + (index + 1));
const moveId = (ply: number) => 'game-session-review-move-' + ply;

function longGame(width: 390 | 1440) {
  const [shown, show] = createSignal(moves.length);
  const calls: (number | 'live')[] = [];
  mountFrame(
    () =>
      frameProps({
        record: record(moves, { displayedPly: shown() }),
        onSeek: (ply) => {
          calls.push(ply);
          if (ply >= 0) show(ply);
        },
        onReturnLive: () => {
          calls.push('live');
          show(moves.length);
        },
      }),
    width
  );
  click('board-moves');
  return calls;
}

function click(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

function checkList(ply: number) {
  const buttons = screen.getAllByTestId(/^game-session-review-move-\d+$/);
  expect(buttons.length).toBeLessThanOrEqual(40);
  const current = buttons.filter(
    (button) => button.getAttribute('aria-current') === 'step'
  );
  expect(current.map((button) => button.dataset['testid'])).toEqual(
    ply === 0 ? [] : [moveId(ply)]
  );
  if (ply > 0)
    expect(screen.getByTestId(moveId(ply)).textContent).toBe('Play ' + ply);
  if (ply === moves.length)
    expect(buttons.map((button) => button.textContent)).toEqual(
      moves.slice(-40)
    );
}

test('a long game offers the first move at the start and restores the latest 40 moves on return to live play', () => {
  const calls = longGame(390);
  checkList(120);
  click(moveId(90));
  checkList(90);
  click('game-session-review-first');
  checkList(0);
  expect(screen.getByTestId(moveId(1))).toBeEnabled();
  click(moveId(1));
  checkList(1);
  click('game-session-review-forward');
  checkList(2);
  click('game-session-review-live');
  checkList(120);
  expect(calls).toEqual([90, 0, 1, 2, 'live']);
});

function jump(value: string) {
  const field = screen.getByLabelText('Go to move number');
  fireEvent.input(field, { target: { value } });
  flush();
  click('game-session-review-seek');
}

test('jumping to an earlier move keeps the absolute move numbers for nearby buttons and steps', () => {
  const calls = longGame(1440);
  click(moveId(81));
  fireEvent.click(screen.getByRole('button', { name: 'Go to move' }));
  flush();
  jump('55');
  checkList(55);
  click(moveId(56));
  checkList(56);
  click('game-session-review-back');
  checkList(55);
  expect(calls).toEqual([81, 55, 56, 55]);
});

test('an empty or invalid jump reports an invalid ply to the room and only explicit zero goes to the start', () => {
  const calls = longGame(390);
  click(moveId(93));
  fireEvent.click(screen.getByRole('button', { name: 'Go to move' }));
  flush();
  for (const value of ['', 'skip', '1.5', '121']) {
    jump(value);
    expect(calls.at(-1)).toBe(-1);
    checkList(93);
  }
  jump('0');
  expect(calls).toEqual([93, -1, -1, -1, -1, 0]);
  checkList(0);
});

test('seeking within the same list keeps the visible move labels', () => {
  const [shown, show] = createSignal(120);
  let reads = 0;
  const movers = moves.map(() => ({
    participant: { gameId: 'fixture', side: 'white' as const },
    get sideLabel() {
      reads++;
      return 'White';
    },
  }));
  mountFrame(
    () =>
      frameProps({
        record: record(moves, { displayedPly: shown(), movers }),
        onSeek: (ply) => show(ply),
      }),
    1440
  );
  click('board-moves');
  expect(reads).toBeGreaterThanOrEqual(40);
  click(moveId(118));
  reads = 0;
  click(moveId(119));
  checkList(119);
  expect(reads).toBe(1);
  click(moveId(81));
  checkList(81);
  expect(reads).toBeGreaterThanOrEqual(40);
});
