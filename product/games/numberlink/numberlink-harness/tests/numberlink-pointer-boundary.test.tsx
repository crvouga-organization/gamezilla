import { expect, test } from 'bun:test';
import { NumberlinkPlayer } from '@product/numberlink-client/numberlink-player';
import {
  FIVE_BY_FIVE,
  PATH_1,
} from '@product/numberlink-client/numberlink-player.example';
import { decodeNumberlinkDefinition } from '@product/numberlink-shared/numberlink-definition';
import { decodeNumberlinkState } from '@product/numberlink-shared/numberlink-state';
import { eventConstructor } from '@platform/bun-test-solid-client/native-event';
import { fireEvent } from '@solidjs/testing-library';
import { isNumberlinkAction } from '../src/numberlink-fixtures';
import {
  playerFixture,
  pointerOn,
  renderNumberlink,
  stubBoardGeometry,
} from './numberlink-client-fixture';

function savedPairIds(definition: string, state: string): string[] {
  const board = decodeNumberlinkDefinition(definition);
  if (!board.valid) throw new Error('The test definition cannot be read');
  const saved = decodeNumberlinkState(board.value, state);
  if (!saved.valid) throw new Error('The saved state cannot be read');
  return saved.value.paths.map((path) => path.pairId);
}

// regression: numberlink-stationary-tap-erases-path
test('a stationary endpoint tap clears its whole path, never leaving a stub', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 2);
    f.pointer('pointerdown', 2);
    f.pointer('pointerup', 2);
    expect(f.actions.map((action) => JSON.parse(action))).toEqual([
      expect.anything(),
      { pairId: 'pair-1', cells: [] },
    ]);
    expect(savedPairIds(f.definition, f.state())).toEqual([]);
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 0);
    expect(f.actions).toHaveLength(2);
  } finally {
    f.view.unmount();
  }
});

test('a stationary tap inside a path cuts it back to that cell', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 2);
    f.pointer('pointerdown', 1);
    f.pointer('pointerup', 1);
    expect(JSON.parse(f.actions[1] ?? 'null')).toEqual({
      pairId: 'pair-1',
      cells: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    });
  } finally {
    f.view.unmount();
  }
});

test('releasing beyond the matching endpoint saves the completed stroke', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    for (const cell of [1, 2, 5]) f.pointer('pointermove', cell);
    f.pointer('pointerup', 5);
    expect(f.actions).toHaveLength(1);
    expect(savedPairIds(f.definition, f.state())).toEqual(['pair-1']);
  } finally {
    f.view.unmount();
  }
});

test('releasing past the next number off the right edge saves the match', () => {
  const actions: string[] = [];
  const view = renderNumberlink(() => (
    <NumberlinkPlayer
      definition="NL1:A1AB/CD2/1C2/D2B"
      state='{"paths":[]}'
      disabled={false}
      onAction={(action) => actions.push(action)}
    />
  ));
  try {
    const board = view.getByRole('group', { name: 'Numberlink board' });
    stubBoardGeometry(board, 200);
    const pointer = pointerOn(board);
    const visibleMatch = [75, 125, 900];
    const fastRelease: number[] = [];
    for (const samples of [visibleMatch, fastRelease]) {
      pointer('pointerdown', 25, 25);
      for (const x of samples) pointer('pointermove', x, 25);
      expect(actions).toHaveLength(0);
      pointer('pointerup', 900, 25);
      expect(actions.map((action) => JSON.parse(action))).toEqual([
        { pairId: 'A', cells: [0, 1, 2].map((x) => ({ x, y: 0 })) },
      ]);
      actions.length = 0;
    }
  } finally {
    view.unmount();
  }
});

test.each(['pointerup', 'lostpointercapture', 'pointercancel', 'blur'])(
  'the green 4s stay joined when a drag ends below First threads 3 via %s',
  (end) => {
    const actions: string[] = [];
    const view = renderNumberlink(() => (
      <NumberlinkPlayer
        definition="NL1:ABC1/2B1/1D1C/1A1D"
        state='{"paths":[]}'
        disabled={false}
        onAction={(action) => actions.push(action)}
      />
    ));
    try {
      const board = view.getByRole('group', { name: 'Numberlink board' });
      stubBoardGeometry(board, 200);
      const pointer = pointerOn(board);
      pointer('pointerdown', 75, 125);
      pointer('pointermove', 125, 125);
      pointer('pointermove', 125, 175);
      pointer('pointermove', 175, 175);
      pointer('pointermove', 175, 230);
      if (end === 'blur') {
        const WindowEvent = eventConstructor(window);
        window.dispatchEvent(new WindowEvent('blur'));
      } else {
        pointer(end, 125, 300);
      }
      expect(actions).toHaveLength(1);
      pointer('pointerup', 125, 300);
      expect(actions.map((action) => JSON.parse(action))).toEqual([
        {
          pairId: 'D',
          cells: [
            { x: 1, y: 2 },
            { x: 2, y: 2 },
            { x: 2, y: 3 },
            { x: 3, y: 3 },
          ],
        },
      ]);
    } finally {
      view.unmount();
    }
  }
);

test('Escape still discards a matched preview before capture is lost', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 2);
    fireEvent.keyDown(f.board, { key: 'Escape' });
    f.pointer('lostpointercapture', 2);
    f.pointer('pointerup', 2);
    expect(f.actions).toEqual([]);
  } finally {
    f.view.unmount();
  }
});

// regression: numberlink-overshoot-cuts-connection
test('overshooting a reached endpoint and wandering back keeps the connection', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    for (const cell of [1, 2, 5, 4, 1]) f.pointer('pointermove', cell);
    f.pointer('pointerup', 1);
    expect(JSON.parse(f.actions[0] ?? 'null')).toEqual({
      pairId: 'pair-1',
      cells: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
      ],
    });
  } finally {
    f.view.unmount();
  }
});

test('returning to the reached endpoint after an overshoot can still retract it', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    for (const cell of [1, 2, 5, 2, 1]) f.pointer('pointermove', cell);
    f.pointer('pointerup', 1);
    expect(JSON.parse(f.actions[0] ?? 'null')).toEqual({
      pairId: 'pair-1',
      cells: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    });
  } finally {
    f.view.unmount();
  }
});

// regression: numberlink-leaving-board-cancels-trace
test('leaving the board keeps the trace and clamps it to the nearest edge cell', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 1);
    f.pointerAt('pointermove', 900, 40);
    expect(f.actions).toEqual([]);
    f.pointerAt('pointermove', 900, -300);
    f.pointerAt('pointerup', 900, -300);
    expect(f.actions.map((action) => JSON.parse(action))).toEqual([
      {
        pairId: 'pair-1',
        cells: [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 2, y: 0 },
        ],
      },
    ]);
  } finally {
    f.view.unmount();
  }
});

test('pressing against another pair endpoint flashes that cell and the stroke still saves', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 3);
    f.pointer('pointermove', 0);
    expect(
      f.view
        .getByTestId('numberlink-board-cell-0')
        .getAttribute('data-rejected')
    ).not.toBeNull();
    f.pointer('pointermove', 4);
    f.pointer('pointermove', 5);
    f.pointer('pointerup', 5);
    expect(f.actions).toHaveLength(1);
    expect(f.view.queryByRole('alert')).toBeNull();
  } finally {
    f.view.unmount();
  }
});

test('dragging across a saved pipe previews it retracting and one release cuts it', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 2);
    f.pointer('pointerdown', 3);
    f.pointer('pointermove', 4);
    f.pointer('pointermove', 1);
    expect(f.actions).toHaveLength(1);
    expect(
      f.board.querySelector('[data-ghost="pair-1-severed"]')
    ).not.toBeNull();
    expect(f.board.querySelector('[data-path="pair-1"]')).toBeNull();
    f.pointer('pointermove', 4);
    expect(f.board.querySelector('[data-ghost="pair-1-severed"]')).toBeNull();
    expect(f.board.querySelector('[data-path="pair-1"]')).not.toBeNull();
    f.pointer('pointermove', 1);
    f.pointer('pointerup', 1);
    expect(f.actions).toHaveLength(2);
    expect(savedPairIds(f.definition, f.state())).toEqual(['pair-2']);
  } finally {
    f.view.unmount();
  }
});

// regression: numberlink-cut-keeps-start-part
test('cutting the middle of a pipe keeps the part still attached to its start', () => {
  const actions: string[] = [];
  const view = renderNumberlink(() => (
    <NumberlinkPlayer
      definition={JSON.stringify(FIVE_BY_FIVE)}
      state={JSON.stringify({ paths: [PATH_1] })}
      disabled={false}
      onAction={(action) => actions.push(action)}
    />
  ));
  try {
    const board = view.getByRole('group', { name: 'Numberlink board' });
    stubBoardGeometry(board, 250);
    const pointerAt = pointerOn(board);
    const pointer = (type: string, index: number) =>
      pointerAt(type, (index % 5) * 50 + 25, Math.floor(index / 5) * 50 + 25);
    for (const index of [5, 6, 7, 8])
      pointer(index === 5 ? 'pointerdown' : 'pointermove', index);
    expect(
      board.querySelector('[data-path="pair-1"]')?.getAttribute('points')
    ).toBe('50,50 150,50 250,50 350,50');
    pointer('pointerup', 8);
    const action: unknown = JSON.parse(actions[0] ?? 'null');
    if (!isNumberlinkAction(action))
      throw new Error('The stroke did not emit a Numberlink action');
    expect(action.pairId).toBe('pair-3');
    expect(action.cells).toHaveLength(4);
  } finally {
    view.unmount();
  }
});

// regression: numberlink-pointer-drawing-misses-escape
test('pointer drawing focuses its start so Escape reaches the active board', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 3);
    const start = f.view.getByTestId('numberlink-board-cell-3');
    expect(document.activeElement).toBe(start);
    f.pointer('pointermove', 4);
    fireEvent.keyDown(start, { key: 'Escape' });
    f.pointer('pointerup', 5);
    expect(f.actions).toEqual([]);
  } finally {
    f.view.unmount();
  }
});

test('native boards reuse a hidden fallback layer through cancellation', () => {
  const bind = (event: Event) => event.preventDefault();
  document.addEventListener('drawingboard', bind);
  try {
    const f = playerFixture();
    try {
      const layer = () =>
        f.board.querySelector('[data-path="pair-1"]')?.closest('svg');
      const reserved = layer();
      expect(reserved?.getAttribute('visibility')).toBe('hidden');
      f.pointer('pointerdown', 0);
      f.pointer('pointermove', 1);
      expect(layer()).toBe(reserved);
      expect(layer()?.hasAttribute('visibility')).toBe(false);
      f.pointer('pointercancel', 1);
      expect(layer()).toBe(reserved);
      expect(layer()?.getAttribute('visibility')).toBe('hidden');
      expect(f.actions).toEqual([]);
    } finally {
      f.view.unmount();
    }
  } finally {
    document.removeEventListener('drawingboard', bind);
  }
});

test('native touch keeps keyboard focus and Escape still cancels the trace', () => {
  const f = playerFixture();
  try {
    const focused = f.view.getByTestId('numberlink-board-cell-3');
    focused.focus();
    f.board.setAttribute('data-native-stroke', '');
    for (const [type, x] of [
      ['pointerdown', 40],
      ['pointermove', 120],
    ] as const) {
      fireEvent(
        f.board,
        new PointerEvent(type, {
          pointerId: 1,
          isPrimary: true,
          pointerType: 'touch',
          button: 0,
          clientX: x,
          clientY: 40,
          bubbles: true,
          cancelable: true,
        })
      );
    }
    expect(document.activeElement).toBe(focused);
    expect(f.board.querySelector('[data-provisional="true"]')).not.toBeNull();
    fireEvent.keyDown(focused, { key: 'Escape' });
    expect(f.board.querySelector('[data-provisional="true"]')).toBeNull();
    expect(f.actions).toEqual([]);
  } finally {
    f.view.unmount();
  }
});

test('a second finger abandons the provisional route through both releases', () => {
  const f = playerFixture();
  const finger = (type: string, id: number, x: number, y: number) =>
    fireEvent(
      f.board,
      new PointerEvent(type, {
        pointerId: id,
        isPrimary: id === 1,
        pointerType: 'touch',
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
      })
    );
  try {
    finger('pointerdown', 1, 40, 40);
    finger('pointermove', 1, 120, 40);
    expect(f.board.querySelector('[data-provisional="true"]')).not.toBeNull();
    finger('pointerdown', 2, 120, 120);
    finger('pointermove', 2, 200, 180);
    finger('pointerup', 2, 200, 180);
    finger('pointermove', 1, 200, 40);
    finger('pointerup', 1, 200, 40);
    expect(f.actions).toEqual([]);
    expect(f.board.querySelector('[data-path]')).toBeNull();
    const first = f.view.getByTestId('numberlink-board-cell-0');
    expect(first.getAttribute('aria-disabled')).toBe('false');
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 2);
    expect(f.actions).toHaveLength(1);
  } finally {
    f.view.unmount();
  }
});

test('in-cell drags and coasting back to the start never tap-clear a saved line', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 2);
    const saved = f.state();
    for (const x of [60, 120, 250]) {
      f.pointer('pointerdown', 0);
      f.pointerAt('pointermove', x, 40);
      f.pointer('pointerup', 0);
      expect(f.state()).toBe(saved);
    }
    f.pointer('pointerdown', 0);
    f.pointerAt('pointerup', 44, 42);
    expect(f.actions).toHaveLength(2);
    expect(savedPairIds(f.definition, f.state())).toEqual([]);
  } finally {
    f.view.unmount();
  }
});

test('browser shortcuts and wheel events remain available on focused cells', () => {
  const f = playerFixture();
  try {
    const first = f.view.getByTestId('numberlink-board-cell-0');
    first.focus();
    for (const key of ['+', '-', '=', '0']) {
      for (const ctrlKey of [false, true]) {
        expect(
          fireEvent.keyDown(first, { key, ctrlKey, cancelable: true })
        ).toBe(true);
      }
    }
    for (const ctrlKey of [false, true]) {
      const event = new MouseEvent('wheel', {
        ctrlKey,
        bubbles: true,
        cancelable: true,
      });
      fireEvent(first, event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(f.actions).toHaveLength(0);
    expect(document.activeElement).toBe(first);
  } finally {
    f.view.unmount();
  }
});

test('a second contact outside the board and window blur cancel without clearing a saved pipe', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 2);
    f.pointer('pointerdown', 0);
    fireEvent(
      document.body,
      new PointerEvent('pointerdown', {
        pointerId: 2,
        pointerType: 'touch',
        bubbles: true,
      })
    );
    f.pointer('pointerup', 0);
    f.pointer('pointerdown', 2);
    const WindowEvent = eventConstructor(window);
    window.dispatchEvent(new WindowEvent('blur'));
    f.pointer('pointerup', 2);
    expect(f.actions).toHaveLength(1);
    expect(savedPairIds(f.definition, f.state())).toEqual(['pair-1']);
  } finally {
    f.view.unmount();
  }
});
