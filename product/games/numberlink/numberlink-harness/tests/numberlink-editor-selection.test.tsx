import { expect, test } from 'bun:test';
import { ClockProvider, useClockContext } from '@platform/clock-client/solid';
import { NumberlinkEditor } from '@product/numberlink-client/numberlink-editor';
import { initialNumberlinkDefinition } from '@product/numberlink-client/numberlink-editor-actions';
import { FIVE_BY_FIVE } from '@product/numberlink-client/numberlink-player.example';
import { fireEvent, within } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  editorFixture,
  pointerOn,
  renderNumberlink,
  stubBoardGeometry,
} from './numberlink-client-fixture';

function chooseTerrain(
  fixture: ReturnType<typeof editorFixture>,
  name: string
) {
  const { view } = fixture;
  fireEvent.click(view.getByRole('button', { name: 'More tools' }));
  fireEvent.click(view.getByRole('radio', { name }));
}

function phoneEditor(fixture: ReturnType<typeof editorFixture>) {
  const region = fixture.view.container;
  region.style.overflowY = 'auto';
  Object.defineProperty(region, 'clientHeight', { value: 397 });
  Object.defineProperty(region, 'scrollHeight', { value: 1150 });
  region.getBoundingClientRect = () => new DOMRect(0, 0, 320, 397);
  const area = fixture.view.getByTestId('numberlink-edit-area');
  area.getBoundingClientRect = () =>
    new DOMRect(16, 120 - region.scrollTop, 288, 390);
  const editing = within(area);
  expect(editing.getByTestId('numberlink-board')).toBeDefined();
  expect(editing.getByTestId('numberlink-placement-target')).toBeDefined();
  return { region, editing };
}

test('resizing brings the board and controls into view without taking keyboard focus', () => {
  const f = editorFixture();
  const phone = phoneEditor(f);
  try {
    fireEvent.click(f.view.getByTestId('numberlink-options-toggle'));
    const columns = phone.editing.getByRole('spinbutton', { name: 'Columns' });
    const board = phone.editing.getByTestId('numberlink-board');
    expect(
      columns.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    columns.focus();
    phone.region.scrollTop = 350;
    fireEvent.keyDown(columns, { key: 'ArrowUp' });
    expect(f.board().width).toBe(4);
    expect(phone.region.scrollTop).toBe(120);
    expect(document.activeElement).toBe(columns);
    fireEvent.keyDown(columns, { key: 'ArrowDown' });
    phone.region.scrollTop = 350;
    fireEvent.keyDown(columns, { key: 'ArrowDown' });
    expect(f.view.getByRole('alert').textContent).toContain('Move endpoints');
    expect(phone.region.scrollTop).toBe(120);
    expect(document.activeElement).toBe(columns);
    expect(f.changes).toHaveLength(2);
  } finally {
    f.view.unmount();
  }
});

test('the touch release opening a removal cannot also click its dialog or target a replacement draft', () => {
  const [draft, setDraft] = createSignal(initialNumberlinkDefinition());
  const changes: string[] = [];
  let paint = () => {};
  const frame = {
    synchronizedWithPaint: true,
    request(draw: (now: number) => void) {
      paint = () => draw(0);
      return 1;
    },
    cancel() {
      paint = () => {};
    },
  };
  const view = renderNumberlink(() => {
    const { clock, timers } = useClockContext();
    return (
      <ClockProvider clock={clock} timers={timers} frame={frame}>
        <NumberlinkEditor
          definition={draft()}
          disabled={false}
          onChange={(value) => changes.push(value)}
        />
      </ClockProvider>
    );
  });
  try {
    fireEvent.click(view.getByRole('radio', { name: 'Erase' }));
    const board = view.getByTestId('numberlink-board');
    stubBoardGeometry(board, 240);
    const send = pointerOn(board);
    const tap = () => {
      send('pointerdown', 40, 40);
      send('pointerup', 40, 40);
      expect(view.queryByRole('dialog')).toBeNull();
    };
    tap();
    setDraft(JSON.stringify(FIVE_BY_FIVE));
    flush();
    paint();
    flush();
    paint();
    flush();
    expect(view.queryByRole('dialog')).toBeNull();
    tap();
    paint();
    flush();
    expect(view.queryByRole('dialog')).toBeNull();
    paint();
    flush();
    expect(view.getByRole('dialog').textContent).toContain('A1 and D3');
    expect(changes).toHaveLength(0);
  } finally {
    view.unmount();
  }
});

test('canceling removal from more tools brings the whole board and active erase tool into view', () => {
  const f = editorFixture();
  const phone = phoneEditor(f);
  try {
    fireEvent.click(f.view.getByRole('button', { name: 'More tools' }));
    fireEvent.click(f.view.getByRole('radio', { name: 'Erase' }));
    fireEvent.click(f.view.getByTestId('numberlink-board-cell-0'));
    phone.region.scrollTop = 0;
    fireEvent.click(f.view.getByRole('button', { name: 'Cancel' }));
    expect(phone.region.scrollTop).toBe(113);
    expect(
      phone.editing.getByRole('radio', { name: 'Erase', checked: true })
    ).toBeDefined();
    expect(phone.editing.getAllByRole('radio')).toHaveLength(3);
    expect(f.changes).toHaveLength(0);
  } finally {
    f.view.unmount();
  }
});

test('canceling a clear returns focus to the visible size controls without editing the board', () => {
  const f = editorFixture();
  const phone = phoneEditor(f);
  try {
    fireEvent.click(f.view.getByTestId('numberlink-options-toggle'));
    const done = phone.editing.getByRole('button', { name: 'Done' });
    const clear = f.view.getByRole('button', { name: 'Clear endpoints' });
    phone.region.scrollTop = 350;
    clear.focus();
    fireEvent.click(clear);
    fireEvent.click(f.view.getByRole('button', { name: 'Cancel' }));
    expect(phone.region.scrollTop).toBe(120);
    expect(document.activeElement === done).toBe(true);
    expect(f.changes).toHaveLength(0);
  } finally {
    f.view.unmount();
  }
});

test('the first tools are for pairs, and folding more tools keeps an active portal and its first tile', () => {
  const f = editorFixture();
  const phone = phoneEditor(f);
  try {
    const tools = within(f.view.getByTestId('numberlink-tools'));
    expect(tools.getAllByRole('radio').map((item) => item.textContent)).toEqual(
      ['Move endpoints', 'New pair', 'Erase']
    );
    expect(f.view.queryByRole('spinbutton')).toBeNull();
    const toggle = f.view.getByRole('button', { name: 'More tools' });
    fireEvent.click(toggle);
    expect(tools.getAllByRole('radio')).toHaveLength(9);
    fireEvent.click(tools.getByRole('radio', { name: 'Portal pair' }));
    fireEvent.click(f.view.getByTestId('numberlink-board-cell-1'));
    phone.region.scrollTop = 350;
    fireEvent.click(toggle);
    expect(phone.region.scrollTop).toBe(120);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(tools.getAllByRole('radio')).toHaveLength(4);
    expect(tools.getByRole('radio', { checked: true }).textContent).toBe(
      'Portal pair'
    );
    expect(
      f.view.getByTestId('numberlink-placement-target').textContent
    ).toContain('Pick an exit. B1');
    expect(f.changes).toHaveLength(0);
    fireEvent.click(f.view.getByTestId('numberlink-board-cell-7'));
    expect(f.board().portals).toHaveLength(1);
    fireEvent.click(tools.getByRole('radio', { name: 'Move endpoints' }));
    expect(tools.getAllByRole('radio')).toHaveLength(3);
    fireEvent.click(f.view.getByTestId('numberlink-options-toggle'));
    fireEvent.click(f.view.getByRole('button', { name: 'Increase Columns' }));
    expect(f.board().width).toBe(4);
    expect(f.board().portals).toHaveLength(1);
    expect(f.changes).toHaveLength(2);
  } finally {
    f.view.unmount();
  }
});

test('a pending clear cannot erase endpoints from a replacement draft', () => {
  const f = editorFixture();
  try {
    fireEvent.click(f.view.getByTestId('numberlink-options-toggle'));
    fireEvent.click(f.view.getByRole('button', { name: 'Clear endpoints' }));
    const confirm = within(f.view.getByRole('dialog')).getByRole('button', {
      name: 'Clear endpoints',
    });
    const replacement = JSON.stringify({ ...f.board(), width: 4 });
    f.setDefinition(replacement);
    expect(f.view.queryByRole('dialog')).toBeNull();
    fireEvent.click(confirm);
    expect(f.definition()).toBe(replacement);
    expect(f.changes).toHaveLength(0);
  } finally {
    f.view.unmount();
  }
});

test('canceling keeps the draft, and removing a pair removes only its own waypoints', () => {
  const f = editorFixture();
  try {
    const locks = [
      { cell: { x: 1, y: 0 }, pairId: 'pair-1' },
      { cell: { x: 1, y: 1 }, pairId: 'pair-2' },
    ] as const;
    f.setDefinition(JSON.stringify({ ...f.board(), locks }));
    fireEvent.click(f.view.getByRole('radio', { name: 'Erase' }));
    const pair = f.view.getByTestId('numberlink-board-cell-3');
    fireEvent.click(pair);
    fireEvent.click(f.view.getByRole('button', { name: 'Cancel' }));
    expect(f.changes).toHaveLength(0);
    fireEvent.click(pair);
    fireEvent.click(f.view.getByRole('button', { name: 'Remove pair' }));
    expect(f.changes).toHaveLength(1);
    expect(f.board().pairs.map((entry) => entry.id)).toEqual([
      'pair-1',
      'pair-3',
    ]);
    expect(f.board().locks).toEqual([locks[0]]);
  } finally {
    f.view.unmount();
  }
});

// regression: numberlink-editor-endpoint-selection-invisible
test('the editor identifies the selected endpoint and updates its location after placement', () => {
  const f = editorFixture();
  try {
    // regression: numberlink-editor-repeated-placement-guidance
    expect(f.view.getAllByText(/empty cell/i)).toHaveLength(1);
    expect(
      f.view.getByTestId('numberlink-placement-target').textContent
    ).toContain('empty cell');
    const selected = () =>
      f.view
        .getByTestId('numberlink-board')
        .querySelector('[aria-current="true"]');
    expect(selected()?.getAttribute('data-cell')).toBe('0');
    expect(
      f.view.getByTestId('numberlink-placement-target').textContent
    ).toContain('A1');
    fireEvent.click(f.view.getByTestId('numberlink-board-cell-2'));
    expect(selected()?.getAttribute('data-cell')).toBe('2');
    expect(
      f.view.getByTestId('numberlink-placement-target').textContent
    ).toContain('C1');
    fireEvent.click(f.view.getByRole('button', { name: 'B1: empty' }));
    expect(f.board().pairs[0]?.endpoints[1]).toEqual({ x: 1, y: 0 });
    expect(selected()?.getAttribute('data-cell')).toBe('0');
    expect(
      f.view.getByTestId('numberlink-placement-target').textContent
    ).toContain('A1');
  } finally {
    f.view.unmount();
  }
});

for (const [name, index, cue] of [
  ['New pair', 1, 'Pick a partner. B1'],
  ['Portal pair', 1, 'Pick an exit. B1'],
  ['Wall', 0, 'Pick a neighbor. A1'],
] as const) {
  test(`${name} can be canceled from another tile or by selecting its first tile again`, () => {
    const f = editorFixture();
    try {
      if (name === 'New pair')
        fireEvent.click(f.view.getByRole('radio', { name }));
      else chooseTerrain(f, name);
      const tile = f.view.getByTestId(`numberlink-board-cell-${index}`);
      const other = f.view.getByTestId('numberlink-board-cell-4');
      const target = f.view.getByTestId('numberlink-placement-target');
      const initial = target.textContent;
      const escape = () =>
        fireEvent.keyDown(other, { key: 'Escape', cancelable: true });
      fireEvent.click(tile);
      expect(target.getAttribute('role')).toBe('status');
      expect(target.textContent).toContain(cue);
      expect(tile.getAttribute('aria-current')).toBe('true');
      other.focus();
      expect(escape()).toBe(false);
      expect(other.ownerDocument.activeElement).toBe(other);
      expect(tile.hasAttribute('aria-current')).toBe(false);
      expect(target.textContent).toBe(initial);
      expect(escape()).toBe(true);
      fireEvent.click(tile);
      expect(target.textContent).toContain(cue);
      fireEvent.click(tile);
      expect(tile.hasAttribute('aria-current')).toBe(false);
      expect(target.textContent).toBe(initial);
      expect(f.changes).toHaveLength(0);
    } finally {
      f.view.unmount();
    }
  });
}

test('a refused second tile keeps the start available to retry or cancel', () => {
  const f = editorFixture();
  const tile = (index: number) =>
    f.view.getByTestId(`numberlink-board-cell-${index}`);
  try {
    chooseTerrain(f, 'Portal pair');
    fireEvent.click(tile(1));
    fireEvent.click(tile(0));
    expect(f.view.getByRole('alert').textContent).toContain(
      'B1 or Esc cancels.'
    );
    expect(tile(1).getAttribute('aria-current')).toBe('true');
    fireEvent.keyDown(tile(0), { key: 'Escape' });
    expect(f.view.queryByRole('alert')).toBeNull();
    expect(tile(1).hasAttribute('aria-current')).toBe(false);
    fireEvent.click(tile(7));
    fireEvent.click(tile(0));
    expect(f.view.getByRole('alert').textContent).toContain(
      'B3 or Esc cancels.'
    );
    fireEvent.click(tile(4));
    expect(f.view.queryByRole('alert')).toBeNull();
    expect(f.changes).toHaveLength(1);
    expect(f.board().portals).toEqual([
      [
        { x: 1, y: 2 },
        { x: 1, y: 1 },
      ],
    ]);
  } finally {
    f.view.unmount();
  }
});

test('builder saves paired features atomically and can erase them after a draft reload', () => {
  const f = editorFixture();
  const click = (index: number) =>
    fireEvent.click(f.view.getByTestId(`numberlink-board-cell-${index}`));
  try {
    fireEvent.click(f.view.getByTestId('numberlink-options-toggle'));
    fireEvent.click(f.view.getByRole('radio', { name: 'Hexagons' }));
    expect(f.board().hex).toBe(true);
    chooseTerrain(f, 'Portal pair');
    click(1);
    expect(f.board().portals).toBeUndefined();
    expect(
      f.view.getByTestId('numberlink-more-tools').getAttribute('aria-expanded')
    ).toBe('true');
    click(7);
    expect(f.board().portals).toHaveLength(1);
    expect(
      f.view.getByTestId('numberlink-more-tools').getAttribute('aria-expanded')
    ).toBe('false');
    expect(
      f.view.getByRole('radio', { name: 'Portal pair', checked: true })
    ).toBeDefined();
    chooseTerrain(f, 'Bridge');
    click(4);
    expect(f.board().bridges).toEqual([{ x: 1, y: 1 }]);
    chooseTerrain(f, 'Wall');
    click(0);
    click(3);
    expect(f.board().walls).toHaveLength(1);
    const saved = f.definition();
    f.setDefinition('bad draft');
    f.setDefinition(saved);
    expect(
      f.view.getByTestId('numberlink-board').querySelectorAll('[data-portal]')
    ).toHaveLength(2);
    fireEvent.click(f.view.getByRole('radio', { name: 'Erase' }));
    click(7);
    expect(f.board().portals).toHaveLength(0);
    chooseTerrain(f, 'Cutout');
    click(1);
    expect(f.board().holes).toEqual([{ x: 1, y: 0 }]);
  } finally {
    f.view.unmount();
  }
});

test('editor taps place once while dragging from a blank and Escape leave the draft alone', () => {
  const f = editorFixture();
  const root = f.view.getByTestId('numberlink-board');
  const tile = f.view.getByTestId('numberlink-board-cell-1');
  root.getBoundingClientRect = () => new DOMRect(0, 0, 240, 240);
  const send = (type: string, x: number) =>
    fireEvent(
      tile,
      new PointerEvent(type, {
        pointerId: 5,
        isPrimary: true,
        button: 0,
        bubbles: true,
        clientX: x,
        clientY: 50,
      })
    );
  try {
    send('pointerdown', 120);
    send('pointermove', 75);
    send('pointerup', 120);
    expect(f.changes).toHaveLength(0);
    send('pointerdown', 120);
    fireEvent.keyDown(tile, { key: 'Escape' });
    send('pointerup', 120);
    expect(f.changes).toHaveLength(0);
    send('pointerdown', 120);
    send('pointerup', 122);
    expect(f.changes).toHaveLength(1);
    expect(f.board().pairs[0]?.endpoints[0]).toEqual({ x: 1, y: 0 });
  } finally {
    f.view.unmount();
  }
});

test('the editor rotates a gate and binds a waypoint to the chosen pair', () => {
  const f = editorFixture();
  const tap = (i: number) =>
    fireEvent.click(f.view.getByTestId(`numberlink-board-cell-${i}`));
  try {
    chooseTerrain(f, 'One-way gate');
    tap(1);
    expect(f.board().gates?.[0]?.direction).toBe('e');
    tap(1);
    expect(f.board().gates?.[0]?.direction).toBe('w');
    chooseTerrain(f, 'Color waypoint');
    tap(4);
    expect(f.board().locks?.[0]?.pairId).toBe(f.board().pairs[0]?.id);
  } finally {
    f.view.unmount();
  }
});
