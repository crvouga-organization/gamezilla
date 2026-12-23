import { expect, test } from 'bun:test';
import { NumberlinkEditorView } from '@libs/numberlink-client-ts/numberlink-editor';
import { NumberlinkPlayer } from '@libs/numberlink-client-ts/numberlink-player';
import { decodeNumberlinkDefinition } from '@libs/numberlink-shared-ts/numberlink-definition';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { renderNumberlink } from './numberlink-client-fixture';

const WRAP_BOARD = 'NL1:A1A/3/B1B;wrap=x';

function playWrap(definition: string) {
  const [state, setState] = createSignal('{"paths":[]}');
  const act = (action: string) => {
    const result = numberlinkPuzzleContent.rules.apply(
      definition,
      state(),
      action
    );
    if (!result.accepted)
      throw new Error('Player sent an illegal wrapped path');
    setState(result.state);
  };
  const view = renderNumberlink(() => (
    <NumberlinkPlayer
      definition={definition}
      state={state()}
      disabled={false}
      onAction={act}
    />
  ));
  const board = view.getByTestId('numberlink-board');
  const cell = (n: number) => view.getByTestId(`numberlink-board-cell-${n}`);
  const key = (n: number, k: string) => {
    fireEvent.keyDown(cell(n), { key: k });
    flush();
  };
  return { view, board, state, cell, key };
}

test('keyboard drawing wraps across opposite edges and splits SVG cable cleanly', () => {
  const f = playWrap(WRAP_BOARD);
  try {
    expect(f.board.getAttribute('data-wrap')).toBe('x');
    expect(f.board.querySelectorAll('[data-warp-seam]').length).toBe(6);

    fireEvent.click(f.cell(0), { detail: 0 });
    flush();
    f.key(0, 'ArrowLeft');
    expect(document.activeElement).toBe(f.cell(2));
    expect(f.board.querySelectorAll('[data-path="A"]').length).toBe(2);
    expect(
      f.board.querySelectorAll('[data-warp-seam][data-active="true"]').length
    ).toBe(2);
    fireEvent.click(f.cell(2), { detail: 0 });
    flush();
    expect(JSON.parse(f.state())).toEqual({
      paths: [
        {
          pairId: 'A',
          cells: [
            { x: 0, y: 0 },
            { x: 2, y: 0 },
          ],
        },
      ],
    });
  } finally {
    f.view.unmount();
  }
});

test('dragging past a wrapped border steps across to the opposite edge smoothly', () => {
  const g = playWrap('NL1:A2A/4/B2B;wrap=x');
  try {
    g.board.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
    const send = (type: string, x: number, y: number) => {
      fireEvent(
        g.board,
        new PointerEvent(type, {
          pointerId: 7,
          button: 0,
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
        })
      );
      flush();
    };
    send('pointerdown', 50, 50);
    send('pointermove', -30, 50);
    send('pointerup', -30, 50);
    expect(JSON.parse(g.state())).toEqual({
      paths: [
        {
          pairId: 'A',
          cells: [
            { x: 0, y: 0 },
            { x: 3, y: 0 },
          ],
        },
      ],
    });
  } finally {
    g.view.unmount();
  }
});

test('editor lets authors toggle wrap-around edges cleanly', () => {
  const [definition, setDefinition] = createSignal(
    JSON.stringify({
      format: 1,
      width: 4,
      height: 4,
      coverage: 'all',
      pairs: [
        {
          id: 'p1',
          label: '1',
          color: 'red',
          endpoints: [
            { x: 0, y: 0 },
            { x: 3, y: 0 },
          ],
        },
      ],
    })
  );
  const view = renderNumberlink(() => (
    <NumberlinkEditorView
      definition={definition()}
      disabled={false}
      onChange={setDefinition}
      createId={() => 'new-pair'}
    />
  ));
  try {
    fireEvent.click(view.getByTestId('numberlink-options-toggle'));
    fireEvent.click(view.getByRole('button', { name: /^Wrap edges / }));
    fireEvent.click(
      view.getAllByText('All edges (torus)').at(-1) ??
        view.getByText('All edges (torus)')
    );
    flush();
    const parsed = decodeNumberlinkDefinition(untrack(definition));
    expect(parsed.valid).toBe(true);
    if (parsed.valid) expect(parsed.value.wrap).toBe('xy');
  } finally {
    view.unmount();
  }
});

test('gates announce direction and waypoints announce pair and sequence', () => {
  const f = playWrap('NL1:A3A/B3B;gate=B1:w;lock=B@B2,B@C2,B@D2');
  try {
    expect(f.cell(1).getAttribute('aria-label')).toContain(
      'One-way gate pointing west'
    );
    expect(f.cell(7).getAttribute('aria-label')).toContain(
      'Waypoint 22: stop 2 for pair 2'
    );
    expect(f.board.querySelectorAll('[data-lock]').length).toBe(3);
    fireEvent.click(f.cell(4), { detail: 0 });
    flush();
    for (const i of [4, 3, 2, 1]) f.key(i, 'ArrowLeft');
    expect(
      f.board.querySelector('[data-gate="w"]')?.getAttribute('data-active')
    ).toBe('true');
  } finally {
    f.view.unmount();
  }
});
