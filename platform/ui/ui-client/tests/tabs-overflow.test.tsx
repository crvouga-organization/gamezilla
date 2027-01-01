import { afterEach, expect, spyOn, test } from 'bun:test';
import { ScreenActivityContext } from '@platform/solid-context-client/screen-activity';
import { Tabs } from '@platform/ui-client/tabs';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library';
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
  const frame = { width: 260, rtl };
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
        const x = frame.rtl ? frame.width - start - width : start;
        return new DOMRect(12 + x - list.scrollLeft, 500, width, 44);
      }
      start += width;
    }
    return measure.call(this);
  });
  return { frame, widths, restore: () => spy.mockRestore() };
}

function expectVisible(list: HTMLElement, button: HTMLElement) {
  const bounds = list.getBoundingClientRect();
  const target = button.getBoundingClientRect();
  expect(target.left).toBeGreaterThanOrEqual(bounds.left);
  expect(target.right).toBeLessThanOrEqual(bounds.right);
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
            <Tabs
              aria-label="Profile"
              items={ITEMS}
              value={tab()}
              onValueChange={select}
              testId="profile"
            />
          </div>
        </ThemeProvider>
      ));
      const list = view.getByRole('tablist');
      const stats = view.getByRole('tab', { name: 'Stats' });
      const first = view.getByRole('tab', { name: 'Activity' });
      const count = view.getByRole('button', { name: 'Win rate' });
      expectVisible(list, stats);
      list.scrollLeft = 0;
      fireEvent.scroll(list);
      expect(list.scrollLeft).toBe(0);
      expectVisible(list, first);
      count.focus();
      select('activity');
      flush();
      expectVisible(list, first);
      select('stats');
      flush();
      expectVisible(list, stats);
      expect(document.activeElement).toBe(count);
      geometry.frame.width -= 40;
      resize.reportHeights(new Map([[list, 44]]));
      expectVisible(list, stats);
      geometry.widths.activity += 30;
      resize.reportHeights(new Map([[first, 44]]));
      expectVisible(list, stats);
      stats.focus();
      fireEvent.keyDown(stats, { key: 'Home' });
      expect(document.activeElement).toBe(first);
      expectVisible(list, first);
      fireEvent.click(stats);
      expectVisible(list, stats);
      expect(document.activeElement).toBe(stats);
      list.scrollLeft = 0;
      fireEvent.scroll(list);
      fireEvent.click(stats);
      expectVisible(list, stats);
      view.unmount();
      expect(resize.targets()).not.toContain(list);
    } finally {
      resize.restore();
      geometry.restore();
    }
  }
);

test('a kept row follows the current direction and stops watching while hidden', async () => {
  const geometry = tabGeometry(false);
  const resize = recordResizeTargets();
  const [active, setActive] = createSignal(false);
  try {
    const view = render(() => (
      <ThemeProvider fixedLayout={{ width: 320, height: 700 }}>
        <ScreenActivityContext value={{ active }}>
          <Tabs
            aria-label="Profile"
            items={ITEMS}
            value="stats"
            testId="profile"
          />
        </ScreenActivityContext>
      </ThemeProvider>
    ));
    const list = view.getByRole('tablist');
    const stats = view.getByRole('tab', { name: 'Stats' });
    expect(resize.targets()).not.toContain(list);
    setActive(true);
    flush();
    expectVisible(list, stats);
    expect(resize.targets()).toContain(list);
    geometry.frame.rtl = true;
    list.dir = 'rtl';
    await waitFor(() => expectVisible(list, stats));
    expect(list.style.getPropertyValue('--tabs-left')).toBe('0px');
    expect(list.style.getPropertyValue('--tabs-right')).not.toBe('0px');
    setActive(false);
    flush();
    expect(resize.targets()).not.toContain(list);
  } finally {
    resize.restore();
    geometry.restore();
  }
});

test('remeasuring and restoring the same type scale cannot strand the selected tab', async () => {
  const geometry = tabGeometry(false);
  const root = document.documentElement;
  const previous = root.getAttribute('style');
  try {
    root.style.setProperty('--ui-font-size-base', '24px');
    const view = render(() => (
      <ThemeProvider fixedLayout={{ width: 320, height: 700 }}>
        <Tabs
          aria-label="Profile"
          items={ITEMS}
          value="stats"
          testId="profile"
        />
      </ThemeProvider>
    ));
    const list = view.getByRole('tablist');
    const stats = view.getByRole('tab', { name: 'Stats' });
    expectVisible(list, stats);
    root.style.removeProperty('--ui-font-size-base');
    list.scrollLeft = 0;
    root.style.setProperty('--ui-font-size-base', '24px');
    await waitFor(() => expectVisible(list, stats));
    list.scrollLeft = 0;
    fireEvent.scroll(list);
    root.style.setProperty('--unrelated-color', 'red');
    await Promise.resolve();
    expect(list.scrollLeft).toBe(0);
  } finally {
    if (previous === null) root.removeAttribute('style');
    else root.setAttribute('style', previous);
    geometry.restore();
  }
});

test('panning away to read earlier tabs survives reflow until keyboard selection resumes', () => {
  const geometry = tabGeometry(false);
  const resize = recordResizeTargets();
  geometry.frame.width = 175;
  try {
    const view = render(() => (
      <ThemeProvider fixedLayout={{ width: 320, height: 700 }}>
        <Tabs
          aria-label="Profile"
          items={ITEMS}
          defaultValue="stats"
          testId="profile"
        />
      </ThemeProvider>
    ));
    const list = view.getByRole('tablist');
    const stats = view.getByRole('tab', { name: 'Stats' });
    stats.focus();
    expectVisible(list, stats);
    list.scrollLeft = 0;
    fireEvent.scroll(list);
    geometry.widths.activity += 20;
    resize.reportHeights(new Map([[list, 44]]));
    expect(list.scrollLeft).toBe(0);
    expect(document.activeElement).toBe(stats);
    fireEvent.keyDown(stats, { key: 'Home' });
    fireEvent.keyDown(document.activeElement ?? stats, { key: 'End' });
    expectVisible(list, stats);
    expect(document.activeElement).toBe(stats);
  } finally {
    resize.restore();
    geometry.restore();
  }
});
