import { afterEach, expect, spyOn, test } from 'bun:test';
import { Tabs } from '@platform/ui-client/tabs';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { recordResizeTargets } from './resize-targets';

afterEach(cleanup);

const ITEMS = [
  { value: 'activity', label: 'Activity' },
  { value: 'matches', label: 'Matches' },
  { value: 'stats', label: 'Stats' },
] as const;

function tabGeometry(rtl: boolean) {
  const widths = { activity: 105, matches: 125, stats: 80 };
  const frame = { width: 260 };
  const measure = HTMLElement.prototype.getBoundingClientRect;
  const spy = spyOn(HTMLElement.prototype, 'getBoundingClientRect');
  spy.mockImplementation(function (this: HTMLElement) {
    if (this.role === 'tablist') return new DOMRect(12, 500, frame.width, 45);
    const list = this.parentElement;
    if (this.role !== 'tab' || !list) return measure.call(this);
    let start = 0;
    for (const { value } of ITEMS) {
      const width = widths[value];
      if (this.dataset['testid'] === `profile-${value}`) {
        const x = rtl ? frame.width - start - width : start;
        return new DOMRect(12 + x - list.scrollLeft, 500, width, 44);
      }
      start += width;
    }
    return measure.call(this);
  });
  return { frame, widths, restore: () => spy.mockRestore() };
}

test.each(['ltr', 'rtl'] as const)(
  'the selected tab stays inside the %s row without moving the page or stealing focus',
  (dir) => {
    const geometry = tabGeometry(dir === 'rtl');
    const resize = recordResizeTargets();
    const [tab, select] = createSignal('stats');
    try {
      const view = render(() => (
        <ThemeProvider fixedLayout={{ width: 320, height: 700 }}>
          <div dir={dir}>
            <button type="button">Win rate</button>
            <Tabs aria-label="Profile" items={ITEMS} value={tab()} onValueChange={select} testId="profile" />
          </div>
        </ThemeProvider>
      ));
      const list = view.getByRole('tablist');
      const stats = view.getByRole('tab', { name: 'Stats' });
      const first = view.getByRole('tab', { name: 'Activity' });
      const count = view.getByRole('button', { name: 'Win rate' });
      const visible = (button: HTMLElement) => {
        const bounds = list.getBoundingClientRect();
        const target = button.getBoundingClientRect();
        expect(target.left).toBeGreaterThanOrEqual(bounds.left);
        expect(target.right).toBeLessThanOrEqual(bounds.right);
      };
      visible(stats);
      count.focus();
      select('activity');
      flush();
      visible(first);
      select('stats');
      flush();
      visible(stats);
      expect(document.activeElement).toBe(count);
      geometry.frame.width -= 40;
      resize.reportHeights(new Map([[list, 44]]));
      visible(stats);
      geometry.widths.activity += 30;
      resize.reportHeights(new Map([[first, 44]]));
      visible(stats);
      stats.focus();
      fireEvent.keyDown(stats, { key: 'Home' });
      expect(document.activeElement).toBe(first);
      visible(first);
      fireEvent.click(stats);
      visible(stats);
      view.unmount();
      expect(resize.targets()).not.toContain(list);
    } finally {
      resize.restore();
      geometry.restore();
    }
  }
);
