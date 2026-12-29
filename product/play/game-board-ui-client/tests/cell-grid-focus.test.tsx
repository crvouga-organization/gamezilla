import { expect, test } from 'bun:test';
import { CellGridBoard } from '@product/game-board-ui-client/cell-grid-board';
import { fireEvent, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

function cells(rows: string[], columns: string[]) {
  return rows.flatMap((row) =>
    columns.map((column) => ({
      id: column + row,
      label: column + row,
      glyph: '',
      tone: 'open' as const,
      enabled: true,
    }))
  );
}

test('target guides read each axis once when aim moves across the board', () => {
  let reads = 0;
  function counted(axis: string[]) {
    return new Proxy(axis, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
  }
  const columns = counted('ABCDEFGHIJ'.split(''));
  const rows = counted(Array.from({ length: 10 }, (_, i) => String(i + 1)));
  const board = cells(rows, columns);
  const [aim, setAim] = createSignal('a1');
  const view = render(() => (
    <CellGridBoard
      testId="targets"
      label="Target grid"
      battleshipSurface="target"
      columnLabels={columns}
      rowLabels={rows}
      cells={board}
      activeCell={aim()}
    />
  ));
  try {
    flush();
    reads = 0;
    setAim('j10');
    flush();
    expect(view.container.querySelectorAll('[data-crosshair]')).toHaveLength(
      19
    );
    expect(
      view.getByTestId('targets-cell-J1').hasAttribute('data-crosshair')
    ).toBe(true);
    expect(
      view.getByTestId('targets-cell-A1').hasAttribute('data-crosshair')
    ).toBe(false);
    expect(view.container.querySelectorAll('[data-active]')).toHaveLength(2);
    expect(reads).toBeLessThanOrEqual(rows.length + columns.length);
  } finally {
    view.unmount();
  }
});

test('a resized grid keeps a single tab stop on the surviving square or the nearest edge', () => {
  const [columns, setColumns] = createSignal(['A', 'B', 'C']);
  const rows = ['1', '2'];
  const view = render(() => (
    <CellGridBoard
      testId="board"
      label="Grid"
      columnLabels={columns()}
      rowLabels={rows}
      cells={cells(rows, columns())}
    />
  ));
  const cell = (name: string) => view.getByRole('button', { name });
  const tabStop = () =>
    view.getAllByRole('button').filter((item) => item.tabIndex === 0);
  cell('B2').focus();
  flush();
  expect(tabStop()).toEqual([cell('B2')]);
  setColumns(['A', 'B']);
  flush();
  expect(tabStop()).toEqual([cell('B2')]);
  setColumns(['A']);
  flush();
  expect(tabStop()).toEqual([cell('A2')]);
  fireEvent.keyDown(cell('A2'), { key: 'ArrowUp' });
  expect(document.activeElement).toBe(cell('A1'));
  view.unmount();
});
