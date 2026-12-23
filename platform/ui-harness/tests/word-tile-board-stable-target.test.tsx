import { expect, spyOn, test } from 'bun:test';
import { TileRack } from '@platform/game-board-ui-client/tile-rack';
import { WordTileBoard } from '@platform/game-board-ui-client/word-tile-board';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { renderUi as render } from './render';

// regression: word-tiles-focus-moves-pointer-target
test('focusing an already visible precision cell keeps it under the pointer', () => {
  const activated: string[] = [];
  const view = render(() => (
    <WordTileBoard
      label="Stable word board"
      testId="stable"
      columnLabels={['a', 'b', 'c']}
      rowLabels={['1', '2', '3']}
      cells={Array.from({ length: 9 }, (_, index) => ({
        id: `${String.fromCharCode(97 + (index % 3))}${Math.floor(index / 3) + 1}`,
        label: `Square ${index}`,
        letter: '',
        points: null,
        square: null,
        state: 'empty',
        enabled: true,
      }))}
      squareText={() => ''}
      onActivate={(id) => activated.push(id)}
    />
  ));
  const viewport = view.getByRole('region', { name: 'Scrollable word board' });
  const target = view.getByTestId('stable-cell-a2');
  viewport.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200);
  target.getBoundingClientRect = () => new DOMRect(32, 64, 44, 44);
  viewport.scrollLeft = 80;
  viewport.scrollTop = 80;
  target.focus();
  expect(viewport.scrollLeft).toBe(80);
  expect(viewport.scrollTop).toBe(80);
  fireEvent.click(target);
  expect(activated).toEqual(['a2']);
});

test('recomputing placement rules during a tap keeps the native follow-up click consumed', () => {
  const [selection, setSelection] = createSignal(0);
  const placement = (version: number) => {
    return { boardId: 'word', place: () => setSelection(version + 1) };
  };
  const view = render(() => (
    <TileRack
      label="Letters"
      testId="held"
      placement={placement(selection())}
      onActivate={() => setSelection((n) => n + 1)}
      tiles={[
        {
          id: 'A',
          letter: 'A',
          points: 1,
          selected: selection() % 2 === 1,
          placed: false,
          label: 'A',
          enabled: true,
        },
      ]}
    />
  ));
  flush();
  const tile = view.getByTestId('held-A');
  const hit = spyOn(document, 'elementFromPoint').mockReturnValue(tile);
  try {
    for (const pointerId of [2, 3]) {
      const contact = {
        pointerId,
        pointerType: 'touch',
        isPrimary: true,
        button: 0,
        clientX: 12,
        clientY: 20,
      };
      fireEvent.pointerDown(tile, contact);
      fireEvent.pointerUp(tile, contact);
      flush();
      expect(untrack(selection)).toBe(pointerId - 1);
      tile.dispatchEvent(
        new PointerEvent('click', {
          ...contact,
          bubbles: true,
          cancelable: true,
          detail: 1,
        })
      );
      flush();
      expect(untrack(selection)).toBe(pointerId - 1);
    }
  } finally {
    hit.mockRestore();
  }
});
