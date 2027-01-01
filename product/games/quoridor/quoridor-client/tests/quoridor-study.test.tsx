import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GamePreferencesDevice } from '@product/game-menu-client/game-preferences-device';
import { encodeQuoridor } from '@product/quoridor-shared/quoridor';
import { trialStart } from '@product/quoridor-shared/quoridor-training';
import { fireEvent } from '@solidjs/testing-library';
import { Loading } from 'solid-js';
import { QuoridorStudy } from '../src/quoridor-trials';

function practice() {
  let solved = 0;
  const exercise = {
    position: encodeQuoridor(trialStart('classic', 'jump')),
    title: 'Set up a jump',
    actions: ['d8'],
    explanation: 'The wall opens a diagonal from d8.',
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

test('an equally ranked setup earns credit and describes the move actually played', async () => {
  const { view, move, solved } = practice();
  try {
    await move('e7');
    expect(await view.findByText(/e7 also works/)).toBeDefined();
    expect(view.container.textContent).not.toContain('diagonal from d8');
    expect(view.queryByRole('button', { name: 'Show hint' })).toBeNull();
    expect(solved()).toBe(1);
  } finally {
    view.unmount();
  }
});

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
