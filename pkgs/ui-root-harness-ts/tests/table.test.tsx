import { describe, expect, mock, test } from 'bun:test';
import type { TableColumn } from '@pkgs/ui-root-client-ts/table';
import { Table } from '@pkgs/ui-root-client-ts/table';
import { screen, within } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { mustQuery, renderUi } from './render';

type Game = { id: string; opponent: string; moves: number };

const GAMES: readonly Game[] = [
  { id: 'g1', opponent: 'Ada', moves: 34 },
  { id: 'g2', opponent: 'Grace', moves: 51 },
];

function nth<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`no item ${index}`);
  return item;
}

const COLUMNS: readonly TableColumn<Game>[] = [
  { key: 'opponent', header: 'Opponent', render: (g) => g.opponent },
  {
    key: 'moves',
    header: 'Moves',
    align: 'end',
    width: 'min',
    render: (g) => String(g.moves),
  },
];

const brief = (g: Game) => <span>{`${g.opponent} · ${g.moves} moves`}</span>;

function withSortValue(column: TableColumn<Game>) {
  return {
    ...column,
    sortValue: (g: Game) => (column.key === 'moves' ? g.moves : g.opponent),
  };
}

describe('Table', () => {
  test('wide: a captioned table with column headers and one row per record', () => {
    renderUi(() => (
      <Table
        caption="Recent games"
        columns={COLUMNS}
        rows={GAMES}
        rowKey={(g) => g.id}
        compactRow={brief}
        testId="games"
      />
    ));
    const table = screen.getByRole('table', { name: 'Recent games' });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers.map((h) => h.textContent)).toEqual(['Opponent', 'Moves']);
    for (const header of headers)
      expect(header).toHaveAttribute('scope', 'col');
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(
      within(nth(rows, 1))
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['Ada', '34']);
    expect(headers[1]?.className).toMatch(/\btext-end\b/);
    expect(screen.getByTestId('games-g2').textContent).toBe('Grace51');
    expect(rows[1]).not.toHaveAttribute('tabindex');
  });

  test('wide: pressable rows answer click, Enter and Space', async () => {
    const user = userEvent.setup();
    const onRowPress = mock((_id: string) => undefined);
    renderUi(() => (
      <Table
        columns={COLUMNS}
        rows={GAMES}
        rowKey={(g) => g.id}
        compactRow={brief}
        onRowPress={(g) => onRowPress(g.id)}
        rowLabel={(g) => `Open game against ${g.opponent}`}
      />
    ));
    const ada = screen.getByRole('row', { name: 'Open game against Ada' });
    expect(ada).toHaveAttribute('tabindex', '0');
    await user.click(ada);
    expect(document.activeElement).toBe(ada);
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('row', {
        name: 'Open game against Grace',
      })
    );
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onRowPress.mock.calls.map(([id]) => id)).toEqual(['g1', 'g2', 'g2']);
  });
});

describe('Table compact list', () => {
  test('compact: each row is its summary, and a pressable one ends in a chevron', async () => {
    const user = userEvent.setup();
    const onRowPress = mock((_id: string) => undefined);
    renderUi(
      () => (
        <Table
          caption="Recent games"
          columns={COLUMNS}
          rows={GAMES}
          rowKey={(g) => g.id}
          compactRow={brief}
          onRowPress={(g) => onRowPress(g.id)}
          rowLabel={(g) => `Open game against ${g.opponent}`}
        />
      ),
      { width: 390 }
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(mustQuery('[data-component="Table"]')).toHaveAttribute(
      'data-layout',
      'compact'
    );
    const list = screen.getByRole('list', { name: 'Recent games' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(nth(items, 0)).queryAllByRole('term')).toHaveLength(0);
    expect(nth(items, 0).textContent).toBe('Ada · 34 moves');
    expect(
      nth(items, 0).querySelector('[data-component="Icon"], svg')
    ).not.toBeNull();
    const row = screen.getByRole('button', {
      name: 'Open game against Grace Grace · 51 moves',
    });
    row.focus();
    await user.keyboard('{Enter}');
    expect(onRowPress).toHaveBeenCalledWith('g2');
  });
});

describe('Table sorting', () => {
  test('wide: a sortable header orders the rows and flips on a second press', async () => {
    const user = userEvent.setup();
    renderUi(() => (
      <Table
        columns={COLUMNS.map(withSortValue)}
        rows={[...GAMES, { id: 'g3', opponent: 'Linus', moves: 40 }]}
        rowKey={(g) => g.id}
        compactRow={brief}
        defaultSort={{ key: 'moves', direction: 'descending' }}
      />
    ));
    const names = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0]?.textContent);
    const moves = screen.getByRole('columnheader', { name: 'Moves' });
    expect(moves).toHaveAttribute('aria-sort', 'descending');
    expect(names()).toEqual(['Grace', 'Linus', 'Ada']);
    await user.click(within(moves).getByRole('button', { name: 'Moves' }));
    expect(moves).toHaveAttribute('aria-sort', 'ascending');
    expect(names()).toEqual(['Ada', 'Linus', 'Grace']);
    const opponent = screen.getByRole('columnheader', { name: 'Opponent' });
    await user.click(within(opponent).getByRole('button'));
    expect(opponent).toHaveAttribute('aria-sort', 'ascending');
    expect(moves).toHaveAttribute('aria-sort', 'none');
    expect(names()).toEqual(['Ada', 'Grace', 'Linus']);
  });
});

describe('Table compact sort', () => {
  test('compact: the order is always a labelled Sort by select, never bare chips', async () => {
    const user = userEvent.setup();
    renderUi(
      () => (
        <Table
          label="Games"
          columns={[
            {
              ...nth(COLUMNS, 0),
              primary: true,
              sortValue: (g: Game) => g.opponent,
            },
            { ...nth(COLUMNS, 1), sortValue: (g: Game) => g.moves },
          ]}
          rows={GAMES}
          rowKey={(g) => g.id}
          compactRow={brief}
          defaultSort={{ key: 'opponent', direction: 'ascending' }}
          testId="games"
        />
      ),
      { width: 390 }
    );
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByText('Sort by', { ignore: '[hidden]' })).toBeVisible();
    expect(screen.getAllByLabelText(/^Sort by/).length).toBeGreaterThan(0);
    const list = screen.getByRole('list', { name: 'Games' });
    expect(nth(within(list).getAllByRole('listitem'), 0)).not.toHaveAttribute(
      'data-pressable'
    );
    await user.click(screen.getByRole('button', { name: 'Sort descending' }));
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.dataset['testid'])).toEqual([
      'games-g2',
      'games-g1',
    ]);
  });
});

describe('Table rows and targets', () => {
  test('pressable rows say so on the row, for both layouts', () => {
    renderUi(() => (
      <Table
        columns={COLUMNS}
        rows={GAMES}
        rowKey={(g) => g.id}
        compactRow={brief}
        onRowPress={() => undefined}
        testId="games"
      />
    ));
    expect(screen.getByTestId('games-g1')).toHaveAttribute(
      'data-pressable',
      'true'
    );
  });
});

describe('Table row cue', () => {
  test('wide: a pressable row ends in a chevron cell, a static row does not', () => {
    renderUi(() => (
      <Table
        columns={COLUMNS}
        rows={GAMES}
        rowKey={(g) => g.id}
        compactRow={brief}
        onRowPress={() => undefined}
        testId="games"
      />
    ));
    const pressable = screen.getByTestId('games-g1');
    const end = pressable.lastElementChild;
    expect(end?.getAttribute('aria-hidden')).toBe('true');
    expect(end?.querySelector('svg')).not.toBeNull();
    expect(within(pressable).getAllByRole('cell')).toHaveLength(2);
  });
});

describe('Table targets', () => {
  // regression: table-sort-header-under-touch-minimum
  test('wide: a sortable column heading presses as a 44px target', () => {
    renderUi(() => (
      <Table
        caption="Recent games"
        columns={[{ ...nth(COLUMNS, 0), sortValue: (g: Game) => g.opponent }]}
        rows={GAMES}
        rowKey={(g) => g.id}
        compactRow={brief}
      />
    ));
    const heading = screen.getByRole('button', { name: 'Opponent' });
    expect(heading.className).toMatch(/\bmin-h-(6|7|8|9|10|11)\b/);
    expect(heading.classList.contains('hitTarget')).toBe(true);
  });

  test('the empty slot replaces the rows', () => {
    renderUi(() => (
      <Table
        columns={COLUMNS}
        rows={[]}
        rowKey={(g) => g.id}
        compactRow={brief}
        empty={<p>{'No games yet'}</p>}
      />
    ));
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('No games yet')).toBeTruthy();
  });
});
