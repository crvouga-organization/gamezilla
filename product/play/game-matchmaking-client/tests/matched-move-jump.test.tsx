import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { GAME, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

const input = 'multiplayer-review-ply';
const go = 'multiplayer-review-seek';
const error = 'multiplayer-review-invalid';

function review(total: number) {
  const moves = Array.from({ length: total }, (_, i) => {
    const number = String(Math.floor(i / 2) + 1);
    const numbering = number + (i % 2 ? '...' : '.');
    const san = i % 2 ? 'e5' : 'e4';
    return { ply: i + 1, san, numbering, name: numbering + ' ' + san };
  });
  const [ply, choose] = createSignal(total);
  const game = {
    ...GAME,
    moves: {
      moves,
      get shownPly() {
        return ply();
      },
      get reviewing() {
        return ply() === total
          ? null
          : { after: moves[ply() - 1]?.name ?? null };
      },
    },
  };
  const view = mountScreen({ stage: 'playing', props: { game } });
  view.set({
    commands: {
      ...view.props().commands,
      chooseMove: choose,
      goToStart: () => choose(0),
      returnToCurrent: () => choose(total),
    },
  });
  screen.getByTestId('multiplayer-open-commands').click();
  screen.getByTestId('multiplayer-open-moves').click();
  flush();
  expect(screen.getByTestId('multiplayer-review-back')).toBeVisible();
  if (total > 40) {
    fireEvent.click(screen.getByTestId('multiplayer-open-jump'));
    flush();
  }
  return ply;
}

function jump(value: string, key?: 'Enter') {
  const open = screen.getByTestId('multiplayer-open-jump');
  if (open.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(open);
    flush();
  }
  const field = within(screen.getByTestId(input)).getByLabelText(
    'Go to move number'
  );
  fireEvent.input(field, { target: { value } });
  if (key) fireEvent.keyDown(field, { key });
  else fireEvent.click(screen.getByTestId(go));
  flush();
}

test('review keeps the selected position, turn and navigation on one board', () => {
  const ply = review(6);
  fireEvent.click(screen.getByTestId('multiplayer-move-2'));
  flush();
  expect(ply()).toBe(2);
  expect(screen.queryByRole('dialog', { name: 'Moves' })).toBeNull();
  const board = screen.getByTestId('slot-board');
  const stage = board.closest('[data-game-fixed]');
  expect(stage).toContainElement(screen.getByTestId('slot-status'));
  expect(stage).toContainElement(screen.getByTestId('multiplayer-move-2'));
  expect(stage).toContainElement(screen.getByTestId('multiplayer-review-back'));
  expect(screen.getByTestId('multiplayer-reviewing')).toHaveTextContent(
    '1... e5'
  );
  fireEvent.click(screen.getByTestId('multiplayer-return-to-current'));
  flush();
  expect(ply()).toBe(6);
  expect(screen.getByTestId('slot-board')).toBe(board);
  fireEvent.click(screen.getByTestId('multiplayer-review-start'));
  flush();
  expect(ply()).toBe(0);
  fireEvent.click(screen.getByTestId('multiplayer-moves-close'));
  flush();
  expect(ply()).toBe(6);
  expect(screen.queryByTestId('multiplayer-moves-close')).toBeNull();
  expect(screen.getByTestId('multiplayer-open-commands')).toBeVisible();
});

test('Go and Enter select absolute plies, including the start and the current position', () => {
  const ply = review(41);
  expect(
    screen.getByText('0 for the start, 41 for the latest move.')
  ).toBeVisible();
  jump('17');
  expect(ply()).toBe(17);
  expect(screen.getByTestId('multiplayer-open-jump')).toHaveAttribute(
    'aria-expanded',
    'false'
  );
  expect(screen.getByTestId('multiplayer-reviewing')).toHaveTextContent(
    '9. e4'
  );
  jump('4', 'Enter');
  expect(ply()).toBe(4);
  expect(screen.getByTestId('multiplayer-open-jump')).toHaveAttribute(
    'aria-expanded',
    'false'
  );
  expect(screen.getByTestId('multiplayer-reviewing')).toHaveTextContent(
    '2... e5'
  );
  jump('0');
  expect(ply()).toBe(0);
  expect(screen.getByTestId('multiplayer-review-start')).toBeDisabled();
  jump('41', 'Enter');
  expect(ply()).toBe(41);
  expect(screen.queryByTestId('multiplayer-reviewing')).toBeNull();
});

test('invalid jumps leave the selected move in place until corrected', () => {
  const ply = review(63);
  jump('46');
  expect(ply()).toBe(46);
  for (const value of ['', '-1', '3.5', '64', '12x']) {
    jump(value, value === '64' ? 'Enter' : undefined);
    expect(screen.getByTestId('multiplayer-open-jump')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByTestId(error)).toBeVisible();
    expect(screen.getByTestId(error)).toHaveTextContent(
      'Enter a whole number from 0 to 63.'
    );
    expect(ply()).toBe(46);
  }
  jump('7', 'Enter');
  expect(ply()).toBe(7);
  expect(screen.queryByTestId(error)).toBeNull();
});

test.each([2, 40])(
  'a %i-ply record keeps step controls without a jump field',
  (total) => {
    review(total);
    expect(screen.queryByTestId(input)).toBeNull();
    expect(screen.queryByTestId(go)).toBeNull();
    expect(screen.queryByTestId(error)).toBeNull();
  }
);

test('a long match jumps across windows without renumbering its moves', () => {
  const ply = review(2000);
  const rows = () =>
    screen.getByTestId('multiplayer-move-list').querySelectorAll('li');
  expect(rows().length).toBeLessThanOrEqual(80);
  expect(screen.getByTestId('multiplayer-move-2000')).toHaveAttribute(
    'aria-current',
    'step'
  );
  jump('413', 'Enter');
  expect(screen.queryByTestId('multiplayer-move-2000')).toBeNull();
  expect(screen.getByTestId('multiplayer-move-413')).toHaveAttribute(
    'aria-current',
    'step'
  );
  fireEvent.click(screen.getByTestId('multiplayer-move-414'));
  flush();
  expect(ply()).toBe(414);
  expect(rows().length).toBeLessThanOrEqual(80);
});
