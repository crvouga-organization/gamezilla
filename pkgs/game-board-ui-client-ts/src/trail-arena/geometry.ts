import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { TrailHeading } from './types';

export type TrailShape = { readonly d: string; readonly count: number };

type Glided = {
  readonly x: number;
  readonly y: number;
  readonly drawn?: { readonly x: number; readonly y: number } | undefined;
};

type Indexed = Glided & { readonly index: number };

export function glideTrailCells(
  riders: readonly Indexed[],
  index: number
): number {
  return riders.some((rider) => rider.index === index && rider.drawn) ? 2 : 0;
}

export function headTransform(rider: Glided, scale: number): string {
  const at = rider.drawn ?? rider;
  return `translate(${at.x + 0.5} ${at.y + 0.5}) scale(${scale})`;
}

export function glideFrom(rider: Glided) {
  const drawn = rider.drawn;
  if (drawn === undefined) return undefined;
  return {
    x: rider.x + Math.sign(drawn.x - rider.x),
    y: rider.y + Math.sign(drawn.y - rider.y),
  };
}

export function glideTip(rider: Glided) {
  const drawn = rider.drawn;
  const from = glideFrom(rider);
  if (drawn === undefined || from === undefined) return undefined;
  return {
    x: Math.min(from.x, drawn.x),
    y: Math.min(from.y, drawn.y),
    width: Math.abs(drawn.x - from.x) + 1,
    height: Math.abs(drawn.y - from.y) + 1,
  };
}

export function withoutGlidingHeads(
  cells: string,
  board: {
    readonly riders: readonly Indexed[];
    readonly width: number;
    readonly height?: number;
  }
): string {
  assert.positiveInteger(
    board.width,
    'trail arena width must be a positive integer'
  );
  const height = board.height ?? Math.floor(cells.length / board.width);
  let masked = cells;
  for (const rider of board.riders) {
    const from = glideFrom(rider);
    if (from === undefined) continue;
    for (const cell of [rider, from]) {
      if (cell.x < 0 || cell.y < 0 || cell.x >= board.width || cell.y >= height)
        continue;
      const at = cell.y * board.width + cell.x;
      if (owner(masked.charCodeAt(at)) !== rider.index) continue;
      masked = `${masked.slice(0, at)}.${masked.slice(at + 1)}`;
    }
  }
  return masked;
}

const OWNERS = 4;

function owner(code: number): number {
  const index = code - 48;
  return index >= 0 && index < OWNERS ? index : -1;
}

export function trailShapes(
  cells: string,
  width: number,
  height: number
): readonly TrailShape[] {
  type Run = {
    x: number;
    y: number;
    end: number;
    bottom: number;
    rider: number;
  };
  const parts: Run[][] = [[], [], [], []];
  const columns: Run[] = [];
  function appendSpan(rider: number, x: number, end: number, y: number) {
    const prior = columns[x];
    if (prior?.bottom === y && prior.end === end && prior.rider === rider) {
      prior.bottom++;
      return;
    }
    const run = { x, y, end, bottom: y + 1, rider };
    columns[x] = run;
    parts[rider]?.push(run);
  }
  const counts = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    let start = 0;
    let current = -1;
    for (let x = 0; x <= width; x++) {
      const next = x < width ? owner(cells.charCodeAt(y * width + x)) : -1;
      if (next >= 0) counts[next] = (counts[next] ?? 0) + 1;
      if (next === current) continue;
      if (current >= 0) appendSpan(current, start, x, y);
      start = x;
      current = next;
    }
  }
  return parts.map((part, index) => ({
    d: part
      .map(
        ({ x, y, end, bottom }) =>
          `M${x} ${y}h${end - x}v${bottom - y}h${x - end}z`
      )
      .join(''),
    count: counts[index] ?? 0,
  }));
}

const ROTATION: Readonly<Record<TrailHeading, number>> = {
  up: 0,
  right: 90,
  down: 180,
  left: 270,
};

export function headingRotation(heading: TrailHeading): number {
  return ROTATION[heading];
}

const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));

export function followAxis(cell: number, extent: number, previous?: number) {
  const visible = extent / FOLLOW_ZOOM;
  const centred = cell - visible / 2;
  const origin =
    previous === undefined
      ? centred
      : Math.max(centred - 2, Math.min(centred + 2, previous));
  return clamp(origin, extent - visible);
}

export const FOLLOW_ZOOM = 1.65;
