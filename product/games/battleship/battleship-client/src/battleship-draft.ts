import { assert } from '@platform/assert-shared/singleton';
import {
  type BoardSpec,
  CLASSIC,
  isShipId,
  type ShipId,
  shipLength,
} from '@product/battleship-shared/battleship-board';
import {
  FLEET_PREFIX,
  type PlacedShip,
} from '@product/battleship-shared/battleship-fleet';
import {
  type Orientation,
  offsetCell,
  type Placement,
  placementCells,
} from '@product/battleship-shared/battleship-grid';
import {
  isNoTouchPosition,
  setupBoard,
  shipHalo,
} from '@product/battleship-shared/battleship-spacing';
export type Draft = ReadonlyMap<ShipId, PlacedShip> & {
  readonly board?: BoardSpec;
  readonly noTouch?: boolean;
};
export type PlacementRefusal =
  | { readonly kind: 'touching'; readonly other: ShipId }
  | { readonly kind: 'off-board' }
  | { readonly kind: 'overlap'; readonly other: ShipId };
export type PlacementOutcome =
  | { readonly ok: true; readonly draft: Draft }
  | { readonly ok: false; readonly refusal: PlacementRefusal };
export type PlacementPreview = {
  readonly ship?: ShipId | undefined;
  readonly orientation?: Orientation | undefined;
  readonly cells: readonly string[];
  readonly valid: boolean;
};

const ENTRY_PATTERN = /^([a-z]+)@([a-l](?:1[0-2]|[1-9]))([hv])$/;

function parseEntry(entry: string): PlacedShip | null {
  const match = ENTRY_PATTERN.exec(entry);
  const ship = match?.[1];
  if (match === null || ship === undefined || !isShipId(ship)) return null;
  const orientation: Orientation = match[3] === 'v' ? 'v' : 'h';
  const placement = { bow: match[2] ?? '', orientation };
  const length = shipLength(ship);
  const cells = placementCells(placement, length);
  return cells === null ? null : { ship, length, ...placement, cells };
}
export function parseDraft(setup: string, position?: string): Draft {
  const draft = Object.assign(new Map<ShipId, PlacedShip>(), {
    noTouch: isNoTouchPosition(position),
    board: setupBoard(position),
  });
  if (!setup.startsWith(FLEET_PREFIX)) return draft;
  const occupied = new Set<string>();
  for (const entry of setup.slice(FLEET_PREFIX.length).split(';')) {
    const ship = parseEntry(entry);
    if (ship === null || draft.has(ship.ship)) continue;
    if (
      !draft.board.ships.some((s) => s.id === ship.ship) ||
      ship.cells.some(
        (cell) => occupied.has(cell) || !draft.board.contains(cell)
      )
    )
      continue;
    for (const cell of ship.cells) occupied.add(cell);
    draft.set(ship.ship, ship);
  }
  return draft;
}
export function encodeDraft(draft: Draft): string {
  const entries = (draft.board ?? CLASSIC).ships.flatMap(({ id }) => {
    const ship = draft.get(id);
    return ship === undefined ? [] : [`${id}@${ship.bow}${ship.orientation}`];
  });
  return entries.length === 0 ? '' : FLEET_PREFIX + entries.join(';');
}
export function draftShipAt(draft: Draft, cell: string): PlacedShip | null {
  for (const ship of draft.values()) if (ship.cells.includes(cell)) return ship;
  return null;
}
export function unplacedShips(draft: Draft): readonly ShipId[] {
  return (draft.board ?? CLASSIC).ships
    .map((ship) => ship.id)
    .filter((id) => !draft.has(id));
}
function overlapping(
  draft: Draft,
  ship: ShipId,
  cells: readonly string[]
): ShipId | null {
  for (const cell of cells) {
    const other = draftShipAt(draft, cell);
    if (other !== null && other.ship !== ship) return other.ship;
  }
  return null;
}
export function placeInDraft(
  draft: Draft,
  ship: ShipId,
  placement: Placement
): PlacementOutcome {
  const length = shipLength(ship);
  const cells = placementCells(placement, length);
  if (cells === null || !cells.every((draft.board ?? CLASSIC).contains))
    return { ok: false, refusal: { kind: 'off-board' } };
  const other = overlapping(draft, ship, cells);
  if (other !== null) return { ok: false, refusal: { kind: 'overlap', other } };
  if (draft.noTouch) {
    const adjacent = overlapping(draft, ship, [...shipHalo(cells)]);
    if (adjacent !== null)
      return { ok: false, refusal: { kind: 'touching', other: adjacent } };
  }
  const next = Object.assign(new Map(draft), {
    noTouch: draft.noTouch ?? false,
    board: draft.board ?? CLASSIC,
  });
  next.set(ship, { ship, length, ...placement, cells });
  return { ok: true, draft: next };
}
export function removeFromDraft(draft: Draft, ship: ShipId): Draft {
  const next = Object.assign(new Map(draft), {
    noTouch: draft.noTouch ?? false,
    board: draft.board ?? CLASSIC,
  });
  next.delete(ship);
  return next;
}
export function previewPlacement(
  draft: Draft,
  ship: ShipId,
  placement: Placement
): PlacementPreview {
  const delta =
    placement.orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
  const length = shipLength(ship);
  const cells = Array.from({ length }, (_, step) =>
    offsetCell(placement.bow, delta, step, draft.board?.size ?? 10)
  ).filter((cell): cell is string => cell !== null);
  return {
    ship,
    orientation: placement.orientation,
    cells,
    valid: placeInDraft(draft, ship, placement).ok,
  };
}

export type FleetDrag = {
  preview: (cell: string | null) => void;
  drop: (cell: string) => void;
};
type DragContext = {
  draft: Draft;
  selected: ShipId | null;
  orientation: Orientation;
  show: (preview: PlacementPreview | null) => void;
  place: (ship: ShipId, placement: Placement) => void;
};
export function pickUpShip(
  context: DragContext,
  origin: string
): FleetDrag | undefined {
  const hull = draftShipAt(context.draft, origin);
  const ship = hull?.ship ?? context.selected;
  if (!ship) return;
  const orientation = hull?.orientation ?? context.orientation;
  const offset = hull?.cells.indexOf(origin) ?? 0;
  const delta = orientation === 'h' ? { dc: 1, dr: 0 } : { dc: 0, dr: 1 };
  const bowAt = (cell: string) => offsetCell(cell, delta, -offset);
  let previous: string | null | undefined;
  return {
    preview(cell) {
      if (cell === previous) return;
      previous = cell;
      if (!cell) {
        context.show(null);
        return;
      }
      const bow = bowAt(cell);
      if (bow)
        context.show(
          previewPlacement(context.draft, ship, { bow, orientation })
        );
      else {
        const length = shipLength(ship);
        assert.positiveInteger(
          length,
          'ship length must be a positive integer'
        );
        assert.inRange(
          length,
          1,
          16,
          'ship length must be within board bounds'
        );
        const cells = Array.from({ length }, (_, i) =>
          offsetCell(cell, delta, i - offset)
        ).filter((at): at is string => at !== null);
        context.show({ valid: false, cells });
      }
    },
    drop(cell) {
      const bow = bowAt(cell);
      if (bow) context.place(ship, { bow, orientation });
    },
  };
}
