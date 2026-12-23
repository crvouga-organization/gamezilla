import { afterEach, expect, test } from 'bun:test';
import { reviewMoments } from '@product/game-session-client/companion-review-view';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ReviewMoves } from '@platform/game-ui-client/game-subject';
import type {
  MoveGrade,
  MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function verdict(ply: number, grade: MoveGrade): MoveVerdict {
  return {
    ply,
    side: ply % 2 === 1 ? 'white' : 'black',
    label: `m${ply}`,
    grade,
    firstSeatShare: 0.5,
    score: '0.0',
    accuracy: 100,
    better: null,
    message: '',
    mood: 'calm',
    remarks: [],
  };
}

function review(
  total: number,
  you: boolean
): NonNullable<Parameters<typeof reviewMoments>[0]> {
  return {
    id: 'g',
    total,
    verdicts: [
      verdict(1, 'best'),
      verdict(2, 'blunder'),
      verdict(3, 'mistake'),
      verdict(4, 'good'),
      verdict(5, 'brilliant'),
    ],
    sides: [
      { side: 'white', name: 'Avery', you },
      { side: 'black', name: 'Bot', you: false },
    ],
    summary: { message: 'A clean win.', mood: 'delighted' },
    pointed: null,
    onPoint: () => undefined,
  };
}

function mount(moments: readonly number[]) {
  const [ply, seek] = createSignal(0);
  renderWithI18n(() => (
    <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
      <ReviewMoves
        source="replay"
        total={5}
        ply={ply()}
        onSeek={seek}
        moments={moments}
      />
    </TaskContext>
  ));
  const press = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Next key move' }));
    flush();
    return ply();
  };
  return { press };
}

test('the key moves are the person’s own turning points, everyone’s for a watcher, none while the game is still being read', () => {
  expect(reviewMoments(review(5, true))).toEqual([3, 5]);
  expect(reviewMoments(review(5, false))).toEqual([2, 3, 5]);
  expect(reviewMoments(review(9, true))).toEqual([]);
  expect(reviewMoments(null)).toEqual([]);
});

test('Next key move goes to each one in turn and stops after the last', () => {
  const { press } = mount([3, 5]);
  expect(press()).toBe(3);
  expect(press()).toBe(5);
  expect(
    screen
      .getByRole('button', { name: 'Next key move' })
      .hasAttribute('disabled')
  ).toBe(true);
});

test('a game whose moves are not graded has no key move control', () => {
  mount([]);
  expect(screen.queryByRole('button', { name: 'Next key move' })).toBeNull();
  expect(screen.getByRole('button', { name: /Next move/ })).toBeTruthy();
});
