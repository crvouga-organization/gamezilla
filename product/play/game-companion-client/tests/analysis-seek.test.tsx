import { expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { MoveVerdict } from '@platform/turn-game-shared/game-companion';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { MoveAnalysis } from '../src/analysis';
import { EXAMPLE_VERDICTS } from '../storybook/fixtures/review-example-data';

test('grade jumps follow only the selected player, wrap and include newly reviewed moves', () => {
  const seats = ['white', 'black', 'red', 'blue'] as const;
  const all: MoveVerdict[] = EXAMPLE_VERDICTS.slice(0, 8).map((v, i) => ({
    ...v,
    side: seats[i % 4] ?? 'white',
    grade: i === 3 ? 'best' : 'mistake',
  }));
  const sides = seats.map((side) => ({ side, name: side }));
  const [count, read] = createSignal(4);
  const [ply, seek] = createSignal(8);
  const afterJump = mock();
  const view = renderWithI18n(() => (
    <MoveAnalysis
      purpose="report"
      review={{ verdicts: all.slice(0, count()), total: 8, sides }}
      ply={ply()}
      onSeek={seek}
      jumpEnabled
      afterJump={afterJump}
    />
  ));
  const select = (key: string, expected: number) => {
    fireEvent.click(view.getByTestId('review-grade-' + key));
    flush();
    expect(untrack(ply)).toBe(expected);
  };
  select('red-mistake', 3);
  expect(view.queryByTestId('review-grade-blue-mistake')).toBeNull();
  read(8);
  flush();
  select('red-mistake', 7);
  select('red-mistake', 3);
  select('blue-mistake', 8);
  select('blue-best', 4);
  expect(afterJump).toHaveBeenCalledTimes(5);
  fireEvent.input(view.getByRole('slider'), { target: { value: '1' } });
  expect(untrack(ply)).toBe(1);
  expect(afterJump).toHaveBeenCalledTimes(5);
  view.unmount();
});

test('a report explains the selected move and direction only as the review supplies them', () => {
  const sides = [
    { side: 'black', name: 'Ada' },
    { side: 'white', name: 'Ivy' },
  ] as const;
  const [read, setRead] = createSignal<readonly MoveVerdict[]>([]);
  const [ply, seek] = createSignal(1);
  const view = renderWithI18n(() => (
    <MoveAnalysis
      purpose="report"
      review={{ verdicts: read(), total: 2, sides }}
      ply={ply()}
      onSeek={seek}
    />
  ));
  const slider = view.getByRole('slider', { name: 'Move through the game' });
  expect(view.getByText('Move 1 of 2')).toBeVisible();
  expect(view.getByText('Review pending')).toBeVisible();
  expect(slider).not.toHaveAttribute('aria-describedby');
  setRead(EXAMPLE_VERDICTS.slice(0, 1));
  flush();
  const key = view.getByText('Higher favors Ivy. Lower favors Ada.');
  expect(key).toBeVisible();
  expect(slider).toHaveAttribute('aria-describedby', key.id);
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    'Move 1 of 2, e4, Book, +0.3'
  );
  expect(view.getByText('Ivy · e4 · Book')).toBeVisible();
  expect(view.getByText('+0.3')).toBeVisible();
  fireEvent.input(slider, { target: { value: '2' } });
  flush();
  expect(view.getByText('Review pending')).toBeVisible();
  expect(view.queryByText('+0.3')).toBeNull();
  setRead(EXAMPLE_VERDICTS.slice(0, 2).map((move) => ({ ...move, score: '' })));
  flush();
  expect(view.getByText('Ada · e5 · Book')).toBeVisible();
  expect(slider).toHaveAttribute('aria-valuetext', 'Move 2 of 2, e5, Book');
  fireEvent.input(slider, { target: { value: '0' } });
  flush();
  expect(view.getByText('Starting position')).toBeVisible();
  expect(view.queryByText('Review pending')).toBeNull();
  expect(view.queryByText('Ada · e5 · Book')).toBeNull();
  view.unmount();
});

test('a report with several rivals does not attribute every dip to one opponent', () => {
  const sides = [
    { side: 'white', name: 'Ivy' },
    { side: 'black', name: 'Ada' },
    { side: 'red', name: 'Jay' },
  ] as const;
  const view = renderWithI18n(() => (
    <MoveAnalysis
      purpose="report"
      review={{
        verdicts: EXAMPLE_VERDICTS,
        total: EXAMPLE_VERDICTS.length,
        sides,
      }}
      ply={1}
      onSeek={mock()}
    />
  ));
  expect(
    view.getByText('Higher favors Ivy. Lower favors the other players.')
  ).toBeVisible();
  view.unmount();
});
