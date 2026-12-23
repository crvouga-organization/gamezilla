import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@platform/bun-test-solid-client/render';
import {
  type MoveChoice,
  MoveChoices,
} from '@platform/game-board-ui-client/letters';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, fireEvent } from '@solidjs/testing-library';

afterEach(cleanup);

function action(
  selected: string[],
  id: MoveChoice['id'],
  label: string,
  rest: Partial<MoveChoice> = {}
): MoveChoice {
  return {
    id,
    label,
    testId: `tools-${id}`,
    disabled: false,
    onPress: () => selected.push(id),
    ...rest,
  };
}

function row(selected: string[]) {
  return render(() => (
    <TaskContext scope="content">
      <MoveChoices
        testId="tools"
        actions={[
          action(selected, 'submit', 'Play word'),
          action(selected, 'recall', 'Recall tiles'),
          action(selected, 'undo', 'Undo', { disabled: true }),
          action(selected, 'shuffle', 'Shuffle rack'),
          action(selected, 'pass', 'Pass'),
          action(selected, 'exchange', 'Exchange tiles'),
        ]}
      />
    </TaskContext>
  ));
}

test('rarer commands disclose, keep disabled semantics and restore focus without hiding the move', () => {
  const selected: string[] = [];
  const view = row(selected);
  const more = view.getByTestId('tools-more');
  expect(view.queryByTestId('tools-undo')).toBeNull();
  expect(view.queryByTestId('tools-pass') === null).toBe(true);
  fireEvent.click(more);
  expect(view.getAllByRole('button', { name: 'Play word' })).toHaveLength(1);
  expect(view.getByTestId('tools-undo').hasAttribute('disabled')).toBe(true);
  fireEvent.click(view.getByTestId('tools-pass'));
  expect(selected).toEqual(['pass']);
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement === more).toBe(true);
  fireEvent.click(more);
  fireEvent.keyDown(view.getByTestId('tools-pass'), { key: 'Escape' });
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement === more).toBe(true);
});

test('shuffle and recall stay beside the move, once, whether More is open or not', () => {
  const selected: string[] = [];
  const view = row(selected);
  fireEvent.click(view.getByTestId('tools-shuffle'));
  fireEvent.click(view.getByTestId('tools-recall'));
  expect(selected).toEqual(['shuffle', 'recall']);
  fireEvent.click(view.getByTestId('tools-more'));
  expect(view.getAllByRole('button', { name: 'Shuffle rack' })).toHaveLength(1);
  expect(view.getAllByRole('button', { name: 'Recall tiles' })).toHaveLength(1);
});

test('the ways to end a turn without a word are listed apart from the tools', () => {
  const view = row([]);
  fireEvent.click(view.getByTestId('tools-more'));
  const ending = view.getByRole('group', { name: 'Instead of playing a word' });
  expect(ending.contains(view.getByTestId('tools-pass'))).toBe(true);
  expect(ending.contains(view.getByTestId('tools-exchange'))).toBe(true);
  expect(ending.contains(view.getByTestId('tools-undo'))).toBe(false);
});

test('a press outside the open list closes it', () => {
  const view = row([]);
  const more = view.getByTestId('tools-more');
  fireEvent.click(more);
  fireEvent.pointerDown(view.getByTestId('tools-undo'));
  expect(more.getAttribute('aria-expanded')).toBe('true');
  fireEvent.pointerDown(document.body);
  expect(more.getAttribute('aria-expanded')).toBe('false');
});
