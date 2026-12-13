import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import {
  type MoveChoice,
  MoveChoices,
} from '@pkgs/ui-semantic-client-ts/semantic-selection';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent } from '@solidjs/testing-library';

afterEach(cleanup);

test('rarer commands disclose, keep disabled semantics and restore focus without hiding the move', () => {
  const selected: string[] = [];
  const action = (
    id: MoveChoice['id'],
    label: string,
    rest: Partial<MoveChoice> = {}
  ): MoveChoice => ({
    id,
    label,
    testId: `tools-${id}`,
    disabled: false,
    onPress: () => selected.push(id),
    ...rest,
  });
  const view = render(() => (
    <TaskContext scope="content">
      <MoveChoices
        testId="tools"
        actions={[
          action('submit', 'Play word'),
          action('recall', 'Recall tiles'),
          action('undo', 'Undo', { disabled: true }),
          action('pass', 'Pass'),
        ]}
      />
    </TaskContext>
  ));
  const more = view.getByTestId('tools-more');
  expect(view.queryByTestId('tools-recall')).toBeNull();
  expect(view.queryByTestId('tools-pass') === null).toBe(true);
  fireEvent.click(more);
  expect(view.getByTestId('tools-recall')).toBeTruthy();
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
