import { CellGridBoard } from '@pkgs/game-board-ui-client-ts/cell-grid-board';
import type { JSX } from '@solidjs/web';

const ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];
const COLUMNS = ['1', '2', '3', '4', '5', '6'];
const FLEET = ['B2', 'B3', 'B4', 'D1', 'E1', 'F4', 'F5'];

/** A small fleet to place before play starts, as Battleship asks of each side. */
export function StorySetupBoard(props: {
  readonly placed: number;
  readonly locked: boolean;
}): JSX.Element {
  const ships = () => FLEET.slice(0, props.placed);
  return (
    <CellGridBoard
      label="Your fleet"
      testId="game-session-setup"
      columnLabels={COLUMNS}
      rowLabels={ROWS}
      cells={ROWS.flatMap((row) =>
        COLUMNS.map((column) => {
          const id = `${row}${column}`;
          const ship = ships().includes(id);
          return {
            id,
            glyph: ship ? '●' : '',
            tone: ship ? 'occupied' : 'open',
            enabled: !props.locked,
            label: ship ? `${id}: your ship` : `${id}: open water`,
          };
        })
      )}
      onActivate={() => undefined}
    />
  );
}
