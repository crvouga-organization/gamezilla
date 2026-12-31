import { expect, test } from 'bun:test';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { createListVirtualizer } from '../src/virtual-list/virtualizer';

type ListOptions = ReturnType<Parameters<typeof createListVirtualizer>[0]>;

const threeRowsIn = (
  element: HTMLElement,
  heard: (HTMLElement | null)[]
): ListOptions => ({
  count: 3,
  estimateSize: () => 40,
  initialRect: { width: 300, height: 120 },
  getScrollElement: () => element,
  observeElementRect: () => undefined,
  observeElementOffset: (instance) => {
    heard.push(instance.scrollElement);
    return undefined;
  },
});

test('a list follows its new scroller although it still shows the same rows', () => {
  const heard: (HTMLElement | null)[] = [];
  const first = document.createElement('div');
  const second = document.createElement('div');
  const [scroller, move] = createSignal(first);
  const seen: { list?: ReturnType<typeof createListVirtualizer> } = {};
  function Probe() {
    seen.list = createListVirtualizer(() => threeRowsIn(scroller(), heard));
    return null;
  }
  const view = render(() => <Probe />);
  flush();
  expect(heard).toEqual([first]);
  const rows = seen.list?.items().map(({ index }) => index);
  move(second);
  flush();
  expect(seen.list?.items().map(({ index }) => index)).toEqual(rows);
  expect(heard).toEqual([first, second]);
  view.unmount();
});
