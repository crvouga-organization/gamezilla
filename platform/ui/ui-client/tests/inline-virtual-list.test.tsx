import { afterEach, expect, test } from 'bun:test';
import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';
import { recordResizeTargets } from './resize-targets';

afterEach(cleanup);

function scrollTo(element: HTMLElement, top: number) {
  element.scrollTop = top;
  element.dispatchEvent(new Event('scroll'));
  flush();
}

const rows = Array.from({ length: 2_000 }, (_, index) => `row-${index}`);

function renderPage() {
  const [height, resize] = createSignal(200);
  let calls = 0;
  const view = render(() => {
    const retained = (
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
    );
    return (
      <Show when={height()} keyed>
        {(size) => (
          <div
            data-testid="scroll"
            style={{ 'overflow-y': 'auto' }}
            ref={(element) => {
              Object.defineProperty(element, 'clientHeight', {
                get: () => (element.isConnected ? size : 0),
              });
            }}
          >
            <div data-testid="content">{retained}</div>
          </div>
        )}
      </Show>
    );
  });
  const scroller = () => view.getByTestId('scroll');
  const content = () => view.getByTestId('content');
  const list = view.getByTestId('inline');
  const position = (header: number) => {
    list.getBoundingClientRect = () =>
      new DOMRect(0, header - scroller().scrollTop, 300, rows.length * 40);
  };
  const countKeys = () => {
    const count = calls;
    calls = 0;
    return count;
  };
  return { view, list, scroller, content, resize, position, countKeys };
}

test('a retained list keeps its position, focus and measurements across both scrollport changes', async () => {
  const { targets, reportHeights, restore } = recordResizeTargets();
  try {
    const { view, list, scroller, content, resize, position, countKeys } =
      renderPage();
    position(100);
    reportHeights(new Map([[content(), 80_100]]));
    flush();
    scrollTo(scroller(), 4100);
    await Promise.resolve();
    const button = view.getByText('row-101');
    button.focus();
    flush();

    const replace = async (height: number, header: number, first: Element) => {
      const previous = scroller();
      button.blur();
      position(header);
      resize(height);
      flush();
      reportHeights(new Map([[first, 0]]));
      flush();
      await Promise.resolve();
      flush();
      expect(targets()).toContain(scroller());
      expect(targets()).toContain(content());
      expect(targets().every((target) => target.isConnected)).toBe(true);
      expect(list.querySelectorAll('[role="listitem"]').length).toBeLessThan(
        30
      );
      expect(document.activeElement === button).toBe(true);
      scrollTo(previous, 0);
    };

    countKeys();
    await replace(360, 100, content());
    expect(scroller().scrollTop).toBe(4100);
    expect(view.getByText('row-100')).toBeInTheDocument();
    expect(countKeys()).toBeLessThan(rows.length);

    scrollTo(scroller(), 8100);
    expect(view.queryByText('row-100')).toBeNull();
    expect(document.activeElement === button).toBe(true);
    expect(countKeys()).toBeLessThan(rows.length);
    position(260);
    reportHeights(new Map([[content(), 80_260]]));
    flush();
    await replace(200, 200, scroller());
    expect(scroller().scrollTop).toBe(8200);
    expect(view.getByText('row-200')).toBeInTheDocument();

    button.blur();
    await Promise.resolve();
    flush();
    expect(button.isConnected).toBe(false);
    scrollTo(scroller(), 12200);
    expect(view.getByText('row-300')).toBeInTheDocument();
    view.unmount();
    expect(targets()).toHaveLength(0);
  } finally {
    restore();
  }
});

test('a partly visible list keeps its focused row in place and yields to a new focus target', async () => {
  const { reportHeights, restore } = recordResizeTargets();
  try {
    const { view, scroller, content, resize, position } = renderPage();
    position(140);
    reportHeights(new Map([[content(), 80_140]]));
    flush();
    scrollTo(scroller(), 60);
    const first = view.getByText('row-0');
    first.focus();
    flush();
    const before = content();
    first.blur();
    position(240);
    resize(360);
    flush();
    await Promise.resolve();
    reportHeights(new Map([[before, 0]]));
    flush();
    expect(document.activeElement === first).toBe(true);
    expect(scroller().scrollTop).toBe(160);

    const next = view.getByText('row-1');
    first.blur();
    resize(200);
    flush();
    next.focus();
    await Promise.resolve();
    flush();
    expect(document.activeElement === next).toBe(true);
    view.unmount();
  } finally {
    restore();
  }
});

test('the browser can adjust the scroll position for a shrinking header before delivering its scroll event', async () => {
  const { reportHeights, restore } = recordResizeTargets();
  try {
    const { view, scroller, content, position } = renderPage();
    position(2200);
    reportHeights(new Map([[content(), 82_200]]));
    flush();
    scrollTo(scroller(), 6200);
    await Promise.resolve();
    const visible = view.getByText('row-100');
    position(100);
    scroller().scrollTop = 4100;
    reportHeights(new Map([[content(), 80_100]]));
    flush();
    expect(visible.isConnected).toBe(true);
    expect(scroller().scrollTop).toBe(4100);
    view.unmount();
  } finally {
    restore();
  }
});
