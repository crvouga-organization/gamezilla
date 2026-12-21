import { expect, test } from 'bun:test';
import { NumberlinkPlayer } from '@libs/numberlink-client-ts/numberlink-player';
import { FIVE_BY_FIVE } from '@libs/numberlink-client-ts/numberlink-player.example';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { decodeNumberlinkState } from '@libs/numberlink-shared-ts/numberlink-state';
import { createSignal } from 'solid-js';
import {
  playerFixture,
  pointerOn,
  renderNumberlink,
  stubBoardGeometry,
} from './numberlink-client-fixture';

function boardPlayer(definition: string, initial = '{"paths":[]}') {
  const [state, setState] = createSignal(initial);
  const actions: string[] = [];
  const view = renderNumberlink(() => (
    <NumberlinkPlayer
      definition={definition}
      state={state()}
      disabled={false}
      onAction={(action) => {
        const applied = numberlinkPuzzleContent.rules.apply(
          definition,
          state(),
          action
        );
        if (!applied.accepted)
          throw new Error('Player emitted an invalid action');
        actions.push(action);
        setState(applied.state);
      }}
    />
  ));
  const board = view.getByRole('group', { name: 'Numberlink board' });
  return { view, board, state, actions };
}

test('cutting a corner diagonally around another endpoint routes cleanly without flashing blocked', () => {
  const f = boardPlayer('NL1:AB1B/4/3A/4');
  try {
    stubBoardGeometry(f.board, 200);
    const pointer = pointerOn(f.board);
    pointer('pointerdown', 25, 25);
    pointer('pointermove', 75, 75);
    expect(
      f.view
        .getByTestId('numberlink-board-cell-1')
        .getAttribute('data-rejected')
    ).toBeNull();
    pointer('pointerup', 75, 75);
    expect(f.actions.map((a) => JSON.parse(a))).toEqual([
      {
        pairId: 'A',
        cells: [
          { x: 0, y: 0 },
          { x: 0, y: 1 },
          { x: 1, y: 1 },
        ],
      },
    ]);
  } finally {
    f.view.unmount();
  }
});

test('grazing a blocked endpoint on one frame recovers smoothly when the pointer enters the diagonal cell', () => {
  const f = boardPlayer('NL1:AB1B/4/3A/4');
  try {
    stubBoardGeometry(f.board, 200);
    const pointer = pointerOn(f.board);
    pointer('pointerdown', 25, 25);
    pointer('pointermove', 75, 25);
    pointer('pointermove', 75, 75);
    pointer('pointerup', 75, 75);
    expect(f.actions.map((a) => JSON.parse(a))).toEqual([
      {
        pairId: 'A',
        cells: [
          { x: 0, y: 0 },
          { x: 0, y: 1 },
          { x: 1, y: 1 },
        ],
      },
    ]);
  } finally {
    f.view.unmount();
  }
});

test('diagonal corner cut around a saved pipe preserves the saved pipe instead of slicing it', () => {
  const f = boardPlayer(JSON.stringify(FIVE_BY_FIVE));
  try {
    stubBoardGeometry(f.board, 250);
    const pointer = pointerOn(f.board);
    pointer('pointerdown', 25, 75);
    for (const [x, y] of [
      [75, 75],
      [125, 75],
      [125, 125],
      [125, 175],
    ] as const) {
      pointer('pointermove', x, y);
    }
    pointer('pointerup', 125, 175);
    expect(f.actions).toHaveLength(1);

    pointer('pointerdown', 25, 25);
    pointer('pointermove', 75, 25);
    pointer('pointermove', 125, 25);
    pointer('pointermove', 175, 75);
    pointer('pointerup', 175, 75);

    const decoded = decodeNumberlinkState(FIVE_BY_FIVE, f.state());
    expect(decoded.valid).toBe(true);
    if (!decoded.valid) throw new Error('Expected valid Numberlink state');
    expect(
      decoded.value.paths.find((p) => p.pairId === 'pair-3')?.cells
    ).toHaveLength(5);
    expect(
      decoded.value.paths.find((p) => p.pairId === 'pair-1')?.cells
    ).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 1 },
    ]);
  } finally {
    f.view.unmount();
  }
});

test('entering the last cell before a boxed-in terminal auto-finishes into the terminal', () => {
  const f = boardPlayer('NL1:A1AB/CD2/1C2/D2B');
  try {
    stubBoardGeometry(f.board, 200);
    const pointer = pointerOn(f.board);
    pointer('pointerdown', 25, 25);
    pointer('pointermove', 75, 25);
    expect(
      f.board.querySelector('[data-path="A"]')?.getAttribute('data-connected')
    ).toBe('true');
    pointer('pointerup', 75, 25);
    expect(f.actions.map((a) => JSON.parse(a))).toEqual([
      {
        pairId: 'A',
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

test('releasing at the last cell surrounded by other pipes auto-finishes into the terminal', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 3);
    f.pointer('pointerup', 5);
    f.pointer('pointerdown', 0);
    f.pointer('pointermove', 1);
    f.pointer('pointerup', 1);
    expect(JSON.parse(f.actions[1] ?? 'null')).toEqual({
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

test('releasing near the terminal edge magnetically snaps into the matching endpoint', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointerAt('pointermove', 120, 40);
    f.pointerAt('pointerup', 148, 40);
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

test('completing the last cell on the board auto-finishes into the final terminal during drag', () => {
  const f = playerFixture();
  try {
    f.pointer('pointerdown', 0);
    f.pointer('pointerup', 2);
    f.pointer('pointerdown', 3);
    f.pointer('pointerup', 5);
    f.pointer('pointerdown', 6);
    f.pointer('pointermove', 7);
    expect(
      f.board
        .querySelector('[data-path="pair-3"]')
        ?.getAttribute('data-connected')
    ).toBe('true');
    f.pointer('pointerup', 7);
    expect(
      numberlinkPuzzleContent.rules.complete(f.definition, f.state())
    ).toBe(true);
  } finally {
    f.view.unmount();
  }
});
