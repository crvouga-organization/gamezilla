import { afterEach, expect, test } from 'bun:test';
import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { recordResizeTargets } from './resize-targets';

afterEach(cleanup);

function scrollport(height: number) {
  const scroller = document.createElement('div');
  const content = document.createElement('div');
  scroller.style.overflowY = 'auto';
  Object.defineProperty(scroller, 'clientHeight', {
    get: () => (scroller.isConnected ? height : 0),
  });
  scroller.append(content);
  return { scroller, content };
}

function scrollTo(element: HTMLElement, top: number) {
  element.scrollTop = top;
  element.dispatchEvent(new Event('scroll'));
  flush();
}

// regression: inline-list-loses-rows-when-the-screen-changes-scrollports
test('a retained inline list follows the new scrollport even at the same margin', async () => {
  const { targets, reportHeights, restore } = recordResizeTargets();
  const rows = Array.from({ length: 2_000 }, (_, index) => `row-${index}`);
  let calls = 0;
  let page = scrollport(200);
  let header = 100;
  document.body.append(page.scroller);
  try {
    const view = render(
      () => (
        <InlineVirtualList
          dataSet={{ testid: 'inline' }}
          items={rows}
          keyExtractor={(item) => {
            calls++;
            return item;
          }}
          estimateSize={40}
          renderItem={(item) => <button type="button">{item}</button>}
        />
      ),
      { container: page.content }
    );
    const list = view.getByTestId('inline');
    list.getBoundingClientRect = () =>
      new DOMRect(0, header - page.scroller.scrollTop, 300, rows.length * 40);
    reportHeights(new Map([[page.content, 80_100]]));
    flush();
    scrollTo(page.scroller, 4100);
    await Promise.resolve();
    const button = view.getByText('row-101');
    button.focus();
    flush();

    for (const [height, margin] of [[360, 100], [200, 200]] as const) {
      const old = page;
      page = scrollport(height);
      header = margin;
      old.scroller.replaceWith(page.scroller);
      page.content.append(list);
      reportHeights(new Map([[old.scroller, 0], [old.content, 0]]));
      flush();
      await Promise.resolve();
      flush();
      expect(page.scroller.scrollTop).toBe(4000 + margin);
      expect(targets()).toContain(page.scroller);
      expect(targets()).toContain(page.content);
      expect(targets()).not.toContain(old.scroller);
      expect(targets()).not.toContain(old.content);
      expect(list.contains(button)).toBe(true);
      expect(list.textContent).toContain('row-100');
      expect(list.querySelectorAll('[role="listitem"]').length).toBeLessThan(30);

      calls = 0;
      scrollTo(old.scroller, 0);
      expect(list.textContent).toContain('row-100');
      scrollTo(page.scroller, 8000 + margin);
      expect(list.textContent).toContain('row-200');
      expect(list.textContent).not.toContain('row-100');
      scrollTo(page.scroller, 4000 + margin);
      expect(calls).toBeLessThan(rows.length);
    }
    view.unmount();
    expect(targets()).toHaveLength(0);
  } finally {
    page.scroller.remove();
    restore();
  }
});
