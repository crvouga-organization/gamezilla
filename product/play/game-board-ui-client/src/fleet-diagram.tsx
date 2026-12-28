import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { BattleshipShipDock } from './battleship-ship-dock';
import type { BattleshipShipClass } from './battleship-ships';
import { BattleshipWholeBoard } from './battleship-target-layout';
import { CellGridBoard, type CellGridCell } from './cell-grid-board';
import styles from './fleet-diagram.module.css';

const FILES = 'abcdefghij'.split('');
const COLUMNS = FILES.map((file) => file.toUpperCase());
const ROWS = FILES.map((_, index) => String(index + 1));
const CELLS = ROWS.flatMap((row) => FILES.map((file) => file + row));

export type FleetVessel = {
  readonly ship: BattleshipShipClass;
  readonly name: string;
  readonly cells: readonly [string, ...string[]];
};

type Placing = {
  readonly ship: BattleshipShipClass;
  readonly name: string;
  readonly detail: string;
  readonly orientation: 'h' | 'v';
  readonly rotate: () => void;
  readonly available: (cell: string) => boolean;
  readonly place: (cell: string) => void;
};

function hull({ ship, cells }: FleetVessel) {
  const bow = cells[0];
  return {
    ship,
    bow,
    col: FILES.indexOf(bow.charAt(0)),
    row: Number(bow.slice(1)) - 1,
    orientation: cells[1]?.charAt(0) === bow.charAt(0) ? 'v' : 'h',
    length: cells.length,
    state: 'afloat',
  } as const;
}

/** Show only the supplied vessels. With no active placement the chart is read-only. */
export function FleetDiagram(props: {
  readonly testId: string;
  readonly label: string;
  readonly ships: readonly FleetVessel[];
  readonly placing?: Placing | undefined;
}): JSX.Element {
  const cells = createMemo(() =>
    CELLS.map((id): CellGridCell => {
      const ship = props.ships.find((vessel) => vessel.cells.includes(id));
      return {
        id,
        glyph: '',
        tone: ship ? 'occupied' : 'open',
        label: `${id.toUpperCase()}: ${ship?.name ?? 'open water'}`,
        enabled: !ship && props.placing?.available(id) === true,
      };
    })
  );
  return (
    <div class={styles['diagram']} data-fleet-diagram="">
      <BattleshipWholeBoard scrolls>
        <CellGridBoard
          battleshipSurface="fleet"
          battleshipShips={props.ships.map(hull)}
          fill
          label={props.label}
          testId={`${props.testId}-grid`}
          cellTestId={(cell) => `${props.testId}-cell-${cell}`}
          columnLabels={COLUMNS}
          rowLabels={ROWS}
          cells={cells()}
          onActivate={props.placing?.place}
          cue="pick"
        />
      </BattleshipWholeBoard>
      <Show when={props.placing}>
        {(next) => (
          <BattleshipShipDock
            label="Ships"
            ships={[
              {
                id: next().ship,
                name: next().name,
                detail: next().detail,
                placed: false,
                testId: `${props.testId}-ship-${next().ship}`,
              },
            ]}
            value={next().ship}
            orientation={next().orientation}
            onChange={next().rotate}
            onRepeat={next().rotate}
          />
        )}
      </Show>
    </div>
  );
}
