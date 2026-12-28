import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { flush } from 'solid-js';
import { Details, Narrative } from '../src/semantic-content';
import { TaskContext } from './task-context';

for (const width of [390, 1280]) {
  test(`help anchors beside its question mark at width ${width}`, () => {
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
      trigger.getBoundingClientRect = () => new DOMRect(24, 100, 32, 32);
      trigger.focus();
      trigger.click();
      flush();
      const dialog = view.getByRole('dialog', { name: 'Play style' });
      expect(dialog.textContent).toContain('Shown as a badge.');
      const panel = dialog.querySelector<HTMLElement>(
        '[data-component="HelpPopover"]'
      );
      expect(panel?.style.top).toBe('142px');
      expect(panel?.style.left).toBe('24px');
      expect(dialog.contains(document.activeElement)).toBe(true);
      const scrim = dialog.querySelector<HTMLElement>('.bg-scrim');
      expect(scrim?.style.getPropertyValue('--spot-x')).toBe('40px');
      expect(panel?.getAttribute('data-side')).toBe('bottom');
      expect(panel?.style.getPropertyValue('--tip-x')).toBe('16px');
      scrim?.click();
      flush();
      expect(view.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(trigger);
      trigger.click();
      flush();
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

// regression: hint-cut-off-by-the-box-around-it
test('the name of a question mark is drawn outside the box that would cut it off', () => {
  const view = renderWithI18n(() => (
    <TaskContext viewport={{ width: 1280, height: 800 }}>
      <section aria-label="Column">
        <Details purpose="help" title="How it works">
          <Narrative purpose="body">Shown as a badge.</Narrative>
        </Details>
      </section>
    </TaskContext>
  ));
  try {
    flush();
    const column = view.getByRole('region', { name: 'Column' });
    const trigger = view.getByRole('button', { name: 'How it works' });
    const hint = view.getByRole('tooltip', { hidden: true });
    expect(column.contains(trigger)).toBe(true);
    expect(trigger.getAttribute('aria-describedby')).toBe(hint.id);
    expect(hint.textContent).toBe('How it works');
    expect(column.contains(hint)).toBe(false);
  } finally {
    view.unmount();
  }
});
