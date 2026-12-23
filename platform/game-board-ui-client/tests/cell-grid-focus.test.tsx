import { expect, test } from 'bun:test';
import { CellGridBoard } from '@platform/game-board-ui-client/cell-grid-board';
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
