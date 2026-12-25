import { expect, test } from 'bun:test';
import { createNumberlinkDrawing } from '@libs/numberlink-client-ts/create-numberlink-drawing';
import { FIVE_BY_FIVE } from '@libs/numberlink-client-ts/numberlink-player.example';
import { applyNumberlinkAction } from '@libs/numberlink-shared-ts/numberlink-state';
import type {
  NumberlinkAction,
  NumberlinkState,
} from '@libs/numberlink-shared-ts/numberlink-types';
import { createRoot, createSignal, flush } from 'solid-js';
import { numberedCells, numberlinkFixture } from '../src/numberlink-fixtures';
import { playerFixture } from './numberlink-client-fixture';

test('finish at end saves a matching endpoint reached while interpolating past it', () => {
  const actions: NumberlinkAction[] = [];
  const { drawing, dispose } = createRoot((dispose) => ({
    dispose,
    drawing: createNumberlinkDrawing({
      definition: () => FIVE_BY_FIVE,
      state: () => ({ paths: [] }),
      disabled: () => false,
      finishAtEnd: () => true,
      onAction: (action) => actions.push(action),
    }),
  }));

  try {
    flush();
    drawing.begin(0);
    for (const { x, y } of numberedCells('B1 B2 B3 B4 C4 D4 E4'))
      drawing.extend(y * FIVE_BY_FIVE.width + x);
    expect(actions).toEqual([]);

    drawing.extend(14);
    const saved = {
      pairId: 'pair-1',
      cells: numberedCells('A1 B1 B2 B3 C3 D3'),
    };
    expect(actions).toEqual([saved]);
    drawing.finish();
    expect(actions).toEqual([saved]);
  } finally {
    dispose();
  }
});

test('a refused Long crossing stroke cuts only after backing out and releasing', () => {
  const definition = numberlinkFixture('Long crossing');
  const initial = {
    paths: [{ pairId: 'first', cells: numberedCells('A2 B2 C2 D2 E2') }],
  };
  const [state, setState] = createSignal<NumberlinkState>(initial);
  const actions: NumberlinkAction[] = [];
  const { drawing, dispose } = createRoot((dispose) => ({
    dispose,
    drawing: createNumberlinkDrawing({
      definition: () => definition,
      state,
      disabled: () => false,
      finishAtEnd: () => false,
      onAction: (action) => {
        actions.push(action);
        const next = applyNumberlinkAction(definition, state(), action);
        if (!next.valid) throw new Error('Drawing emitted an invalid action');
        setState(next.value);
      },
    }),
  }));
  const moveThrough = (route: string) => {
    for (const { x, y } of numberedCells(route))
      drawing.extend(y * definition.width + x);
  };
  const drawToBlockedCell = () => {
    drawing.begin(2);
    moveThrough('C2 B2 A2');
  };

  try {
    flush();
    drawToBlockedCell();
    drawing.finish();
    flush();
    expect(actions).toEqual([]);
    expect(state()).toEqual(initial);

    drawToBlockedCell();
    moveThrough('B2');
    drawing.finish();
    flush();
    const prefix = { pairId: 'second', cells: numberedCells('C1 C2 B2') };
    expect(actions).toEqual([prefix]);
    expect(state()).toEqual({ paths: [prefix] });
  } finally {
    dispose();
  }
});

test('releasing on a diagonal after a refused cell leaves the saved pipe intact', () => {
  const f = playerFixture();
  const saved = {
    paths: [{ pairId: 'pair-2', cells: numberedCells('A2 B2 C2') }],
  };
  try {
    f.setState(JSON.stringify(saved));
    f.pointer('pointerdown', 0);
    for (const cell of [1, 4, 3]) f.pointer('pointermove', cell);
    f.pointer('pointerup', 6);
    expect(f.actions).toEqual([]);
    expect(JSON.parse(f.state())).toEqual(saved);
  } finally {
    f.view.unmount();
  }
});

test('native strokes reconcile deferred labels and keep shared previews current', () => {
  const actions: NumberlinkAction[] = [];
  let sharing = false;
  const { drawing, dispose } = createRoot((dispose) => ({
    dispose,
    drawing: createNumberlinkDrawing({
      definition: () => FIVE_BY_FIVE,
      state: () => ({ paths: [] }),
      disabled: () => false,
      finishAtEnd: () => false,
      sharing: () => sharing,
      onAction: (action) => actions.push(action),
    }),
  }));
  try {
    flush();
    drawing.begin(0);
    drawing.liveStroke.paint = () => true;
    drawing.liveStroke.deferLabels = true;
    drawing.extend(1);
    flush();
    expect(drawing.gesture()?.cells).toEqual(numberedCells('A1'));
    drawing.liveStroke.syncLabels?.();
    flush();
    expect(drawing.labelState().paths[0]?.cells).toEqual(
      numberedCells('A1 B1')
    );
    sharing = true;
    drawing.extend(6);
    flush();
    expect(drawing.gesture()?.cells).toEqual(numberedCells('A1 B1 B2'));
    sharing = false;
    drawing.extend(1);
    drawing.finish();
    flush();
    expect(actions).toEqual([
      { pairId: 'pair-1', cells: numberedCells('A1 B1') },
    ]);
    expect(drawing.gesture()).toBeNull();
  } finally {
    dispose();
  }
});

test('a keyboard stroke survives initial rendering and stops on a new position', () => {
  const actions: NumberlinkAction[] = [];
  const [state, setState] = createSignal<NumberlinkState>({ paths: [] });
  const { drawing, dispose } = createRoot((dispose) => ({
    dispose,
    drawing: createNumberlinkDrawing({
      definition: () => numberlinkFixture('Two rows'),
      state,
      disabled: () => false,
      finishAtEnd: () => false,
      onAction: (action) => actions.push(action),
    }),
  }));
  try {
    drawing.activate(0);
    flush();
    drawing.extend(1);
    drawing.activate(2);
    expect(actions).toEqual([
      { pairId: 'first', cells: numberedCells('A1 B1 C1') },
    ]);
    drawing.activate(3);
    drawing.extend(4);
    setState({ paths: actions });
    flush();
    drawing.activate(5);
    expect(actions).toHaveLength(1);
  } finally {
    dispose();
  }
});
