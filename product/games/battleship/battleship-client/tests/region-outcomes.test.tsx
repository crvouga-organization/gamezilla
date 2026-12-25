import { expect, test } from 'bun:test';
import { shotGridCells } from '@libs/battleship-client-ts/battleship-grid-cells';
import { Waters } from '@pkgs/battleship-board-client-ts/waters';
import { createSignal, flush } from 'solid-js';
import { byTestId, renderBoard } from './render';

// regression: battleship-overview-hides-shot-outcomes
test('every target cell exposes its shot outcome directly without changing a working area', () => {
  const [cells, setCells] = createSignal(
    shotGridCells({
      shots: [
        { cell: 'a1', outcome: 'miss' },
        { cell: 'f10', outcome: 'hit' },
        { cell: 'g10', outcome: 'sunk', ship: 'destroyer' },
      ],
      interactive: true,
      aiming: null,
    })
  );
  renderBoard(() => (
    <Waters
      activity="target"
      preferences={{ coordinates: true, guides: true }}
      vessels={undefined}
      activeCell={undefined}
      cancelAim={undefined}
      label="Targeting"
      testId="outcomes"
      cells={cells()}
      onAim={() => {}}
    />
  ));
  expect(byTestId('outcomes-target-a1').getAttribute('aria-label')).toBe(
    'A1: miss'
  );
  expect(byTestId('outcomes-target-f10').getAttribute('aria-label')).toBe(
    'F10: hit, sunk Destroyer'
  );
  expect(byTestId('outcomes-target-g10').getAttribute('aria-label')).toBe(
    'G10: hit, sunk Destroyer, latest shot'
  );
  setCells(
    shotGridCells({
      shots: [{ cell: 'j10', outcome: 'miss' }],
      interactive: false,
      aiming: null,
    })
  );
  flush();
  expect(byTestId('outcomes-target-j10').getAttribute('aria-label')).toBe(
    'J10: miss, latest shot'
  );
});
