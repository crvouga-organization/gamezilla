import { assert } from '@platform/assert-shared/singleton';
import type { BattleshipShipOverlayItem } from '@product/game-board-ui-client/battleship-ships';
import {
  CellGridBoard,
  CellGridLegend,
} from '@product/game-board-ui-client/cell-grid-board';
import { createMemo, Show } from 'solid-js';
import { BattleshipNavigableGrid } from './navigable-grid';
import type { ShipDrag } from './navigable-grid/contact';
import {
  createWaterRenderer,
  type PlacementCommand,
  placementCommand,
  reportMarks,
  type Water,
} from './water-policy';

export {
  type Boundary,
  type PlacementCommand,
  roundInstruction,
  useShotHistory,
  type Water,
} from './water-policy';
export type Vessel = BattleshipShipOverlayItem;

export type Aids = { coordinates: boolean; guides: boolean };
type Board = {
  label: string;
  testId: string;
  cells: readonly Water[];
  vessels: readonly Vessel[] | undefined;
} & (
  | { activity: 'review'; preferences: Aids }
  | {
      activity: 'defend';
      preferences: Aids;
      ownsFleet: boolean;
      activeCell?: string | null | undefined;
    }
  | {
      activity: 'target';
      preferences: Aids;
      activeCell: string | null | undefined;
      cancelAim: (() => void) | undefined;
      onAim: ((cell: string) => void) | undefined;
      onPreview?: ((cell: string | null) => void) | undefined;
    }
  | {
      activity: 'arrange';
      status: string | undefined;
      onPick: ((cell: string) => void) | undefined;
      pickup: ((cell: string) => ShipDrag | undefined) | undefined;
      onHold: (cell: string) => boolean;
      onPreview: (cell: string | null) => void;
      command: (action: PlacementCommand, cell: string) => boolean;
    }
);

function placementKeys(props: Board, key: string, cell: string) {
  const command = placementCommand(key);
  return (
    props.activity === 'arrange' &&
    command !== undefined &&
    props.command(command, cell)
  );
}

function waterAddress(props: Board, cell: string) {
  switch (props.activity) {
    case 'arrange':
      return props.testId + '-cell-' + cell;
    case 'review':
      return props.testId + '-' + cell;
    case 'target':
      return props.testId + '-target-' + cell;
    case 'defend':
      return props.testId + '-own-' + cell;
  }
}

function gridAddress(id: string, activity: Board['activity']) {
  if (activity === 'target') return id + '-target-grid';
  if (activity === 'defend') return id + '-own-grid';
  return id + '-grid';
}

function feedback(activity: Board['activity']) {
  if (activity === 'arrange') return 'pick';
  if (activity === 'defend') return 'none';
  return undefined;
}

const MAX_BATTLESHIP_GRID_SIZE = 12;

function useCoordinates(props: Board) {
  const size = createMemo(() => Math.sqrt(props.cells.length));
  const columns = createMemo(() => 'ABCDEFGHIJKL'.slice(0, size()).split(''));
  const rows = createMemo(() => {
    const count = size();
    assert.nonNegativeInteger(
      count,
      'battleship board dimension must be a non-negative integer'
    );
    assert.inRange(
      count,
      0,
      MAX_BATTLESHIP_GRID_SIZE,
      'battleship board dimension must be within grid limits'
    );
    return Array.from({ length: count }, (_, i) => String(i + 1));
  });
  return { columns, rows };
}
/** A private fleet, a public shot history, or a player's current placement or aiming task. */
export function Waters(props: Board) {
  const { columns, rows } = useCoordinates(props);
  const render = createWaterRenderer();
  const cells = createMemo(() => props.cells.map(render));
  const own = () =>
    props.activity === 'arrange' ||
    (props.activity === 'defend' && props.ownsFleet);
  const placement = () => (props.activity === 'arrange' ? props : undefined);
  const defend = () => (props.activity === 'defend' ? props : undefined);
  const target = () => (props.activity === 'target' ? props : undefined);
  const preferences = () =>
    props.activity === 'arrange' ? undefined : props.preferences;
  return (
    <Show
      when={props.activity !== 'review'}
      fallback={
        <CellGridBoard
          battleshipSurface="target"
          battleshipShips={props.vessels}
          fill
          label={props.label}
          testId={props.testId}
          cellTestId={(cell) => waterAddress(props, cell)}
          columnLabels={columns()}
          rowLabels={rows()}
          coordinates={preferences()?.coordinates}
          cells={cells()}
        />
      }
    >
      <BattleshipNavigableGrid
        fill
        battleshipSurface={own() ? 'fleet' : 'target'}
        battleshipShips={props.vessels}
        label={props.label}
        testId={gridAddress(props.testId, props.activity)}
        cellTestId={(cell) => waterAddress(props, cell)}
        columnLabels={columns()}
        rowLabels={rows()}
        coordinates={preferences()?.coordinates}
        guides={preferences()?.guides}
        guided={props.activity === 'target'}
        cells={cells()}
        activeCell={target()?.activeCell ?? defend()?.activeCell}
        cancelAim={target()?.cancelAim}
        pickup={placement()?.pickup}
        onHold={placement()?.onHold}
        onPreview={placement()?.onPreview ?? target()?.onPreview}
        onCellKey={
          props.activity === 'arrange'
            ? (key, cell) => placementKeys(props, key, cell)
            : undefined
        }
        describedBy={placement()?.status}
        cue={feedback(props.activity)}
        onActivate={placement()?.onPick ?? target()?.onAim}
      />
    </Show>
  );
}

/** A private fleet, a public shot history, or a player's current placement or aiming task. */
export function WatersKey(props: {
  label: string;
  testId: string;
  outcomes: {
    hit: string;
    miss: string;
    sunk: string;
    ship?: string | undefined;
  };
}) {
  const items = () => {
    const { ship, miss, hit, sunk } = props.outcomes;
    const shots = [
      { ...reportMarks.miss, label: miss },
      { ...reportMarks.hit, label: hit },
      { ...reportMarks.sunk, label: sunk },
    ];
    return ship ? [{ ...reportMarks.ship, label: ship }, ...shots] : shots;
  };
  return (
    <CellGridLegend label={props.label} items={items()} testId={props.testId} />
  );
}
