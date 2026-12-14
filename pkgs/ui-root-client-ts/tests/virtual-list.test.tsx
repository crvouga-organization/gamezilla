import { afterEach, expect, test } from 'bun:test';
import { VirtualList } from '@pkgs/ui-root-client-ts/virtual-list';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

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
