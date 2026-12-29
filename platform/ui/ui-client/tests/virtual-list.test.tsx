import { afterEach, expect, test } from 'bun:test';
import { InlineVirtualList } from '@platform/ui-client/inline-virtual-list';
import { KeepAlivePane } from '@platform/ui-client/screen-focus';
import { VirtualList } from '@platform/ui-client/virtual-list';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { recordResizeTargets } from './resize-targets';

afterEach(cleanup);

test('a prewarmed list waits for visibility and recovers a row measurement interrupted by navigation', async () => {
  const [active, show] = createSignal(false);
  const { targets, restore } = recordResizeTargets();
  try {
    const view = render(() => (
      <KeepAlivePane paneId="results" active={active}>
        <VirtualList
          items={['First', 'Second']}
          keyExtractor={(item) => item}
          renderItem={(item) => item}
          fixedViewport={{ width: 300, height: 200 }}
        />
      </KeepAlivePane>
    ));
    expect(view.queryByText('First')).toBeNull();
    show(true);
    flush();
    const row = view.getByText('First');
    show(false);
    flush();
    await Promise.resolve();
    expect(targets()).toHaveLength(0);
    show(true);
    flush();
    expect(view.getByText('First')).toBe(row);
    expect(targets()).toContain(row);
    view.unmount();
    expect(targets()).toHaveLength(0);
  } finally {
    restore();
  }
});

test('a retained list keeps its rows and scroll position without processing hidden updates', async () => {
  const [active, show] = createSignal(true);
  const rows = Array.from({ length: 2_000 }, (_, i) => `row-${i}`);
  const [items, setItems] = createSignal(rows);
  let keys = 0;
  const view = render(() => (
    <KeepAlivePane paneId="friends" active={active}>
      <VirtualList
        dataSet={{ testid: 'scroller' }}
        items={items()}
        keyExtractor={(item) => {
          keys++;
          return item;
        }}
        renderItem={(item) => item}
        estimateSize={40}
        fixedViewport={{ width: 300, height: 200 }}
      />
    </KeepAlivePane>
  ));
  const scroller = view.getByTestId('scroller');
  const scroll = (top: number) => {
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event('scroll'));
    flush();
  };
  scroll(4000);
  await Promise.resolve();
  const retained = view.getByText('row-100');
  show(false);
  flush();
  keys = 0;
  scroll(0);
  for (let i = 0; i < 5; i++) {
    setItems([...rows].reverse());
    flush();
  }
  expect(keys).toBe(0);
  expect(view.getByText('row-100')).toBe(retained);
  show(true);
  flush();
  expect(scroller.scrollTop).toBe(4000);
  expect(view.getByText('row-1899')).toBeInTheDocument();
  scroll(8000);
  expect(view.getByText('row-1799')).toBeInTheDocument();
});

test('an inline list detaches its row, viewport and margin observers until the parent screen returns', async () => {
  const { targets, restore } = recordResizeTargets();
  const [active, show] = createSignal(true);
  try {
    const view = render(() => (
      <div
        data-testid="scroll"
        style={{ 'overflow-y': 'auto' }}
        ref={(el) => {
          Object.defineProperty(el, 'clientHeight', { value: 200 });
        }}
      >
        <KeepAlivePane paneId="profile" active={active}>
          <InlineVirtualList
            dataSet={{ testid: 'inline' }}
            items={Array.from({ length: 200 }, (_, i) => `row-${i}`)}
            keyExtractor={(item) => item}
            renderItem={(item) => item}
            estimateSize={40}
          />
        </KeepAlivePane>
      </div>
    ));
    const scroll = view.getByTestId('scroll');
    view.getByTestId('inline').getBoundingClientRect = () =>
      new DOMRect(0, -scroll.scrollTop, 300, 8000);
    await Promise.resolve();
    expect(targets()).toContain(scroll);
    const content = scroll.firstElementChild;
    if (!content) throw new Error('Missing scroll content');
    expect(targets()).toContain(content);
    scroll.scrollTop = 1600;
    scroll.dispatchEvent(new Event('scroll'));
    flush();
    await Promise.resolve();
    expect(view.getByText('row-40')).toBeInTheDocument();
    show(false);
    flush();
    expect(targets()).toHaveLength(0);
    scroll.scrollTop = 4000;
    scroll.dispatchEvent(new Event('scroll'));
    flush();
    show(true);
    flush();
    await Promise.resolve();
    expect(view.getByText('row-100')).toBeInTheDocument();
    expect(targets()).toContain(scroll);
    expect(targets()).toContain(view.getByText('row-100'));
    expect(targets().every((element) => element.isConnected)).toBeTrue();
    view.unmount();
    expect(targets()).toHaveLength(0);
  } finally {
    restore();
  }
});

test('scrolling keeps measurements until the list or row estimates change', () => {
  const rows = Array.from({ length: 2_000 }, (_, i) => ({ id: `row-${i}` }));
  const [items, setItems] = createSignal(rows);
  const [height, setHeight] = createSignal(40);
  let keys = 0;
  const view = render(() => (
    <VirtualList
      dataSet={{ testid: 'scroller' }}
      items={items()}
      keyExtractor={(item) => {
        keys += 1;
        return item.id;
      }}
      renderItem={(item) => item.id}
      estimateSize={height()}
      fixedViewport={{ width: 300, height: 200 }}
    />
  ));
  const scroller = view.getByTestId('scroller');
  expect(view.getByText('row-0')).toBeInTheDocument();
  keys = 0;
  for (let i = 1; i <= 10; i++) {
    scroller.scrollTop = i * 400;
    scroller.dispatchEvent(new Event('scroll'));
    flush();
  }
  expect(view.getByText('row-100')).toBeInTheDocument();
  expect(view.queryByText('row-0')).toBeNull();
  expect(keys).toBeLessThan(rows.length);
  setItems([...rows].reverse());
  flush();
  expect(view.getByText('row-1899')).toBeInTheDocument();
  setHeight(80);
  flush();
  expect(view.getByText('row-1949')).toBeInTheDocument();
});

test('a focused button survives scrolling until focus leaves its row', () => {
  const view = render(() => (
    <VirtualList
      dataSet={{ testid: 'scroller' }}
      items={Array.from({ length: 2000 }, (_, i) => 'row-' + String(i))}
      keyExtractor={(id) => id}
      renderItem={(id) => <button type="button">{id}</button>}
      estimateSize={40}
      fixedViewport={{ width: 300, height: 200 }}
    />
  ));
  const scroller = view.getByTestId('scroller');
  const first = view.getByText('row-0');
  first.focus();
  flush();
  scroller.scrollTop = 4000;
  scroller.dispatchEvent(new Event('scroll'));
  flush();
  expect(document.activeElement).toBe(first);
  const next = view.getByText('row-100');
  expect(next.closest('[role="listitem"]')?.getAttribute('aria-posinset')).toBe(
    '101'
  );
  expect(next.closest('[role="listitem"]')?.getAttribute('aria-setsize')).toBe(
    '2000'
  );
  next.focus();
  flush();
  expect(view.queryByText('row-0')).toBeNull();
  expect(document.activeElement).toBe(next);
});

function scrollsNoFurtherThanItsContent(element: HTMLElement): void {
  let top = 0;
  const content = () => {
    const list = element.querySelector<HTMLElement>('[role="list"]');
    return Number.parseFloat(list?.style.height ?? '0') + 100;
  };
  Object.defineProperties(element, {
    clientHeight: { value: 200 },
    clientWidth: { value: 300 },
    scrollHeight: { get: content },
    scrollTop: {
      get: () => top,
      set: (to: number) => {
        top = Math.max(0, Math.min(to, content() - 200));
      },
    },
    scrollTo: {
      value: (to: ScrollToOptions) => {
        element.scrollTop = to.top ?? 0;
      },
    },
  });
}

function renderPageOfRows() {
  const view = render(() => (
    <VirtualList
      ref={scrollsNoFurtherThanItsContent}
      dataSet={{ testid: 'scroller' }}
      items={Array.from({ length: 20 }, (_, i) => `row-${i}`)}
      keyExtractor={(id) => id}
      renderItem={(id) => id}
      estimateSize={40}
      overscan={6}
      footer="What others published"
    />
  ));
  const scroller = view.getByTestId('scroller');
  return {
    scroller,
    rows: () => view.getAllByRole('listitem'),
    list: view.getByRole('list'),
    listHeight: () => view.getByRole('list').style.height,
    jumpToEnd() {
      scroller.scrollTop = 1_000_000;
      scroller.dispatchEvent(new Event('scroll'));
      flush();
    },
    placeOnScreen(text: string) {
      const { transform } = view.getByText(text).style;
      const start = Number.parseFloat(transform.slice('translateY('.length));
      return start - scroller.scrollTop;
    },
  };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  flush();
}

// regression: health-4043-taller-rows-push-the-end-of-a-page-away
test('rows that turn out taller at the end of a page leave everything on screen where it was', async () => {
  const { reportHeights, restore } = recordResizeTargets();
  try {
    const page = renderPageOfRows();
    await settle();
    page.jumpToEnd();
    await settle();
    expect(page.scroller.scrollTop).toBe(700);
    expect(page.placeOnScreen('row-18')).toBe(20);

    reportHeights(new Map(page.rows().map((row) => [row, 60])));
    flush();

    expect(page.listHeight()).toBe(`${11 * 40 + 9 * 60}px`);
    expect(page.placeOnScreen('row-18')).toBe(20);
    expect(page.scroller.scrollTop).toBe(840);
  } finally {
    restore();
  }
});

function rowsArriveTaller(list: HTMLElement, height: number): void {
  const append = list.appendChild.bind(list);
  const insert = list.insertBefore.bind(list);
  const taller = (node: Node): Node => {
    if (node instanceof HTMLElement && node.dataset['index'] !== undefined)
      Object.defineProperty(node, 'offsetHeight', {
        configurable: true,
        value: height,
      });
    return node;
  };
  Object.defineProperties(list, {
    appendChild: { configurable: true, value: (n: Node) => append(taller(n)) },
    insertBefore: {
      configurable: true,
      value: (n: Node, before: Node | null) => insert(taller(n), before),
    },
  });
}

test('rows a jump brings in count at their real height before a frame is drawn', async () => {
  const { restore } = recordResizeTargets();
  try {
    const page = renderPageOfRows();
    rowsArriveTaller(page.list, 60);
    await settle();
    expect(page.listHeight()).toBe(`${20 * 40}px`);

    page.jumpToEnd();
    await settle();

    expect(page.listHeight()).toBe(`${11 * 40 + 9 * 60}px`);
    expect(page.scroller.scrollTop).toBe(11 * 40 + 9 * 60 + 100 - 200);
  } finally {
    restore();
  }
});

test('a prepended inline record updates positions and keeps the focused row mounted offscreen', async () => {
  const rows = Array.from({ length: 200 }, (_, i) => `row-${i}`);
  const [items, setItems] = createSignal(rows);
  const view = render(() => (
    <div
      data-testid="scroll"
      style={{ 'overflow-y': 'auto' }}
      ref={(el) => {
        Object.defineProperty(el, 'clientHeight', { value: 200 });
      }}
    >
      <InlineVirtualList
        items={items()}
        keyExtractor={(item) => item}
        renderItem={(item, index) => (
          <button type="button" data-testid={item}>
            {index() + 1}
          </button>
        )}
        estimateSize={40}
      />
    </div>
  ));
  await Promise.resolve();
  const button = view.getByTestId('row-0');
  button.focus();
  flush();
  setItems(['new', ...rows]);
  flush();
  expect(button.textContent).toBe('2');
  const row = button.closest('[role="listitem"]');
  expect(row?.getAttribute('aria-posinset')).toBe('2');
  expect(row?.getAttribute('data-index')).toBe('1');
  expect(row?.getAttribute('aria-setsize')).toBe('201');
  const scroll = view.getByTestId('scroll');
  scroll.scrollTop = 4000;
  scroll.dispatchEvent(new Event('scroll'));
  flush();
  expect(view.queryByTestId('new')).toBeNull();
  expect(document.activeElement === button).toBe(true);
});

test('a renderer with a numeric index receives the new position when a record moves', () => {
  const [items, setItems] = createSignal(['A', 'B']);
  const view = render(() => (
    <VirtualList
      items={items()}
      keyExtractor={(item) => item}
      renderItem={(item, index) => `${item} at ${index}`}
      fixedViewport={{ width: 300, height: 200 }}
    />
  ));
  expect(view.getByText('A at 0')).toBeInTheDocument();
  setItems(['B', 'A']);
  flush();
  expect(view.getByText('A at 1')).toBeInTheDocument();
  expect(view.getByText('B at 0')).toBeInTheDocument();
});
