import { expect, test } from 'bun:test';
import {
  PathGridBoard,
  type PathGridBoardProps,
} from '@platform/game-board-ui-client/path-grid-board';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function mountStroke() {
  const stroke: NonNullable<PathGridBoardProps['liveStroke']> = {};
  const [columns, setColumns] = createSignal(3);
  const [bridge, setBridge] = createSignal(false);
  const lines: PathGridBoardProps['lines'] = [
    {
      id: 'a',
      cells: [0, 1],
      connected: false,
      provisional: true,
      tone: 'red',
    },
  ];
  const [committed, setCommitted] = createSignal(lines);
  const view = render(() => (
    <PathGridBoard
      columns={columns()}
      rows={3}
      lines={committed()}
      endpoints={[]}
      label="Numberlink"
      testId="paths"
      cellLabel={String}
      liveStroke={stroke}
      terrain={
        bridge()
          ? {
              hex: false,
              bridges: new Set([4]),
              holes: new Set<number>(),
              walls: [],
              portals: [],
            }
          : undefined
      }
    />
  ));
  const paint = () =>
    stroke.paint?.('a', [
      { x: 0, y: 0 },
      { x: 0, y: 1 },
    ]);
  const path = () =>
    view.container.querySelector('[data-path="a"]')?.getAttribute('points');
  return { setColumns, setBridge, setCommitted, view, paint, path, stroke };
}

test('direct stroke painting follows board changes and yields to the full renderer on bridges', () => {
  const { setColumns, setBridge, setCommitted, view, paint, path, stroke } =
    mountStroke();
  flush();
  expect(paint()).toBe(true);
  expect(path()).toBe('50,50 50,150');
  setColumns(4);
  flush();
  expect(paint()).toBe(true);
  expect(path()).toBe('50,50 50,150');
  setBridge(true);
  flush();
  expect(stroke.paint).toBeUndefined();
  expect(path()).toBe('50,50 150,50');
  setBridge(false);
  flush();
  expect(paint()).toBe(true);
  setCommitted([{ id: 'a', cells: [0, 1, 2], connected: true, tone: 'red' }]);
  flush();
  expect(path()).toBe('50,50 150,50 250,50');
  view.unmount();
  expect(stroke.paint).toBeUndefined();
});
