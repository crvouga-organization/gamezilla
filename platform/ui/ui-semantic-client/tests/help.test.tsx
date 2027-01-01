import { expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { flush } from 'solid-js';
import { Details, Narrative } from '../src/semantic-content';
import { TaskContext } from './task-context';

function renderHelp(width: number, onOpen: () => void) {
  return renderWithI18n(() => (
    <TaskContext viewport={{ width, height: 800 }}>
      <Details
        purpose="help"
        title="Play style"
        toggleTestId="style-help"
        onHelpOpen={onOpen}
      >
        <Narrative purpose="body">Shown as a badge.</Narrative>
      </Details>
    </TaskContext>
  ));
}

for (const width of [390, 1280]) {
  test(`help anchors beside its question mark at width ${width}`, () => {
    let openings = 0;
    const view = renderHelp(width, () => {
      openings++;
    });
    try {
      flush();
      const trigger = view.getByRole('button', { name: 'Play style' });
      expect(trigger).toBe(view.getByTestId('style-help'));
      expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
      expect(view.queryByText('Shown as a badge.')).toBeNull();
      expect(openings).toBe(0);
      trigger.getBoundingClientRect = () => new DOMRect(24, 100, 32, 32);
      trigger.focus();
      trigger.click();
      flush();
      const dialog = view.getByRole('dialog', { name: 'Play style' });
      expect(openings).toBe(1);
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
      expect(openings).toBe(1);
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
