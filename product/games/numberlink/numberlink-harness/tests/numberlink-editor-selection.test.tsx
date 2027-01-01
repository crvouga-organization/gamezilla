import { expect, test } from 'bun:test';
import { fireEvent } from '@solidjs/testing-library';
import { editorFixture } from './numberlink-client-fixture';

function chooseTerrain(
  fixture: ReturnType<typeof editorFixture>,
  name: string
) {
  const { view } = fixture;
  fireEvent.click(view.getByRole('button', { name: 'More tools' }));
  fireEvent.click(view.getByRole('radio', { name }));
}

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
