import { afterEach, expect, test } from 'bun:test';
import { waitFor } from '@solidjs/testing-library';
import { markFocus } from '../src/companion-voice';

const HINT = 'data-companion-hint';

afterEach(() => document.body.replaceChildren());

function square(name: string): HTMLElement {
  const cell = document.createElement('div');
  cell.dataset['companionCell'] = name;
  document.body.append(cell);
  return cell;
}

test('marks only the named squares, and clears them when the hint ends', () => {
  const [near, far] = [square('e4'), square('a1')];
  const stop = markFocus({ cells: ['e4'] }, HINT);
  expect(near.hasAttribute(HINT)).toBe(true);
  expect(far.hasAttribute(HINT)).toBe(false);
  stop();
  expect(near.hasAttribute(HINT)).toBe(false);
});

test('the marks stay on the right squares when the board is redrawn or turned', async () => {
  const cell = square('e4');
  const stop = markFocus({ cells: ['e4'] }, HINT);
  cell.dataset['companionCell'] = 'd5';
  const moved = square('e4');
  await waitFor(() => expect(moved.hasAttribute(HINT)).toBe(true));
  expect(cell.hasAttribute(HINT)).toBe(false);
  stop();
});

test('a hint about nothing marks nothing', () => {
  const cell = square('e4');
  markFocus({ cells: [] }, HINT)();
  expect(cell.hasAttribute(HINT)).toBe(false);
});
