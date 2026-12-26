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
