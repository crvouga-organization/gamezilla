import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePreferencesDevice } from '@product/game-menu-client/game-preferences-device';
import {
  encodeQuoridor,
  newQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import { trialStart } from '@product/quoridor-shared/quoridor-training';
import { fireEvent } from '@solidjs/testing-library';
import { Loading } from 'solid-js';
import { QuoridorStudy } from '../src/quoridor-trials';

function practice(
  game = trialStart('classic', 'jump'),
  answer = 'd8',
  explanation = 'The wall opens a diagonal from d8.'
) {
  let solved = 0;
  const exercise = {
    position: encodeQuoridor(game),
    title: 'Set up a jump',
    actions: [answer],
    explanation,
    onSolved: () => {
      solved++;
    },
  };
  const view = renderWithI18n(() => (
    <TaskContext viewport={{ width: 390, height: 844 }}>
      <GamePreferencesDevice>
        <Loading fallback={null}>
          <QuoridorStudy exercises={[exercise]} onExit={() => undefined} />
        </Loading>
      </GamePreferencesDevice>
    </TaskContext>
  ));
  const move = async (name: string) =>
    fireEvent.click(await view.findByTestId('study-board-action-' + name));
  const click = (name: string) =>
    fireEvent.click(view.getByRole('button', { name }));
  return { view, move, click, solved: () => solved };
}

for (const [mode, answer, corners, wall] of [
  ['classic', 'e1h', 'e1, f1, e2 and f2', 'Horizontal wall at e1'],
  ['four', 'e1h', 'e1, f1, e2 and f2', 'Horizontal wall at e1'],
  ['hill', 'd5v', 'd5, e5, d6 and e6', 'Vertical wall at d5'],
] as const) {
  test(
    mode +
      ' retries reveal the area, the intersection and finally the requested wall',
    async () => {
      const { view, click } = practice(trialStart(mode, 'defense'), answer);
      const marked = () =>
        view.container.querySelectorAll('[data-outlined="true"]');
      try {
        await view.findByTestId('study-board');
        expect(marked()).toHaveLength(0);
        click('Show hint');
        expect(view.getByText(/Look in the marked area/)).toBeDefined();
        expect(view.container.textContent).not.toContain(wall);
        expect(marked().length).toBeGreaterThan(4);
        click('Next hint');
        expect(view.container.textContent).toContain(corners);
        expect(marked()).toHaveLength(4);
        for (const cell of marked())
          expect(cell).toHaveAccessibleName(/hint area/);
        click('Show move');
        expect(view.container.textContent).toContain(wall);
        expect(marked()).toHaveLength(2);
        click('Try again');
        expect(marked()).toHaveLength(0);
        expect(view.container.textContent).not.toContain(wall);
      } finally {
        view.unmount();
      }
    }
  );
}

for (const [size, pawn, target] of [
  [5, 'c1', 'b1'],
  [7, 'd1', 'e1'],
] as const) {
  test(`the ${size}×${size} retry guides the authored move and clears the marks on a new attempt`, async () => {
    const { view, move, click } = practice(
      newQuoridor('classic', { size }),
      target
    );
    const marks = () =>
      Array.from(
        view.container.querySelectorAll('[data-outlined="true"]'),
        (node) => node.getAttribute('data-cell')
      );
    try {
      await view.findByTestId('study-board');
      click('Show hint');
      expect(marks()).toContain(pawn);
      expect(marks()).toContain(target);
      click('Next hint');
      expect(marks()).toEqual([pawn]);
      click('Show move');
      expect(marks()).toEqual([target]);
      await move(pawn[0] + '2');
      expect(marks()).toEqual([]);
      expect(view.getByText(/Try again\./)).toBeDefined();
      click('Show hint');
      expect(view.getByText(/Look in the marked area/)).toBeDefined();
    } finally {
      view.unmount();
    }
  });
}

test('the previous wall keeps its spoken history without looking like a fifth hint square', async () => {
  const { view, click } = practice(trialStart('classic', 'defense'), 'e1h');
  try {
    const previous = await view.findByTestId('study-board-action-a1');
    expect(previous).toHaveAttribute('data-emphasis', 'recent');
    click('Show hint');
    click('Next hint');
    expect(previous).toHaveAccessibleName(/last move/);
    expect(previous).toHaveAttribute('data-emphasis', 'none');
    expect(previous).toHaveAttribute('data-outlined', 'false');
    expect(
      view.container.querySelectorAll('[data-outlined="true"]')
    ).toHaveLength(4);
    click('Try again');
    expect(previous).toHaveAttribute('data-emphasis', 'recent');
  } finally {
    view.unmount();
  }
});

test('a mandatory pass has one clue and no redundant reveal button', async () => {
  const line =
    'e2 a4 e8 i6 e1 b4 e7 i5 e2 c4 f7 i6 a1h d4 f6 i5 c7h d3 f5 a3h f7h e3 f4 c5h a7v d2v e4 g3h g1h e2v d1h a5v';
  const { view, click } = practice(
    replayQuoridor('hill', line.split(' ')),
    'pass'
  );
  try {
    await view.findByTestId('study-board');
    click('Show hint');
    expect(view.container.textContent).toContain('Passing is the only option');
    expect(
      view.queryByRole('button', { name: /Show hint|Next hint|Show move/ })
    ).toBeNull();
    expect(
      view.container.querySelectorAll('[data-outlined="true"]')
    ).toHaveLength(1);
  } finally {
    view.unmount();
  }
});

test('an equally ranked setup earns credit and describes the move actually played', async () => {
  const { view, move, solved } = practice();
  try {
    await move('e7');
    expect(await view.findByText(/e7 also works/)).toBeDefined();
    expect(view.container.textContent).not.toContain('diagonal from d8');
    expect(view.queryByRole('button', { name: 'Show hint' })).toBeNull();
    expect(view.container.textContent).not.toContain('Waiting for');
    expect(view.queryByRole('button', { name: 'Move pawn' })).toBeNull();
    expect(solved()).toBe(1);
  } finally {
    view.unmount();
  }
});

for (const mode of ['classic', 'four', 'hill'] as const) {
  test(
    mode + ' keeps a winning practice move in the exercise until retry',
    async () => {
      const answer = mode === 'hill' ? 'e5' : 'e9';
      const explanation = 'You jumped to the goal.';
      const { view, move, click, solved } = practice(
        trialStart(mode, 'finish'),
        answer,
        explanation
      );
      try {
        await move(answer);
        expect(await view.findByText(explanation)).toBeDefined();
        expect(solved()).toBe(1);
        expect(view.container.textContent).not.toContain('moves list');
        expect(view.queryByTestId('study-board-wall-status')).toBeNull();
        click('Try again');
        expect(view.getByRole('button', { name: 'Show hint' })).toBeDefined();
        expect(view.getByTestId('study-board-wall-status')).toBeDefined();
        await move(answer);
        expect(solved()).toBe(2);
      } finally {
        view.unmount();
      }
    }
  );
}

test('only a clean attempt records the solve, and resetting allows another try', async () => {
  const { view, move, click, solved } = practice();
  try {
    await move('c7');
    expect(await view.findByText(/Try again\./)).toBeDefined();
    await move('d8');
    expect(await view.findByText(/diagonal from d8/)).toBeDefined();
    expect(solved()).toBe(0);
    click('Try again');
    click('Show hint');
    await move('d8');
    expect(solved()).toBe(0);
    click('Try again');
    await move('d8');
    expect(solved()).toBe(1);
  } finally {
    view.unmount();
  }
});
