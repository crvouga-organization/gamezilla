import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { flush } from 'solid-js';
import { Details, Narrative } from '../src/semantic-content';
import { TaskContext } from './task-context';

for (const [width, placement] of [
  [390, 'sheetBottomEnter'],
  [1280, 'dialogEnter'],
] as const) {
  test(`optional help opens as ${placement} and closes without leaving the task`, () => {
    const view = renderWithI18n(() => (
      <TaskContext viewport={{ width, height: 800 }}>
        <Details purpose="help" title="Play style" toggleTestId="style-help">
          <Narrative purpose="body">Shown as a badge.</Narrative>
        </Details>
      </TaskContext>
    ));
    try {
      flush();
      const trigger = view.getByRole('button', { name: 'Play style' });
      expect(trigger).toBe(view.getByTestId('style-help'));
      expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
      expect(view.queryByText('Shown as a badge.')).toBeNull();
      trigger.focus();
      trigger.click();
      flush();
      const dialog = view.getByRole('dialog', { name: 'Play style' });
      expect(dialog.textContent).toContain('Shown as a badge.');
      expect(document.querySelector(`.${placement}`)).not.toBeNull();
      view.getByRole('button', { name: 'Close' }).click();
      flush();
      expect(view.queryByRole('dialog')).toBeNull();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);
      trigger.click();
      flush();
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      flush();
      expect(view.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
    } finally {
      view.unmount();
    }
  });
}
