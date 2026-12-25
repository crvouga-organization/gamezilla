import { assert } from '@platform/assert-shared/singleton';
import type { TrailHeading } from './types';

export type TrailShape = { readonly d: string; readonly count: number };

type Glided = {
  readonly x: number;
  readonly y: number;
  readonly drawn?: { readonly x: number; readonly y: number } | undefined;
};

type Indexed = Glided & { readonly index: number };

export function headTransform(rider: Glided, scale: number): string {
  const at = rider.drawn ?? rider;
  return `translate(${at.x + 0.5} ${at.y + 0.5}) scale(${scale})`;
}

function glideFrom(rider: Glided) {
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

const OWNERS = 4;

function owner(code: number): number {
  const index = code - 48;
  return index >= 0 && index < OWNERS ? index : -1;
}

type PreparedTrails = {
  readonly shapes: readonly TrailShape[];
  readonly radar: readonly TrailShape[];
};

function maskHeads(
  mask: Int32Array,
  cells: string,
  riders: readonly Indexed[],
  width: number,
  height: number
) {
  function ownedCell(index: number, x: number, y: number) {
    if (x < 0 || y < 0 || x >= width || y >= height) return -1;
    const at = y * width + x;
    return owner(cells.charCodeAt(at)) === index ? at : -1;
  }

  mask.fill(-1);
  for (const { index, x, y, drawn } of riders) {
    if (!drawn) continue;
    const head = ownedCell(index, x, y);
    const from = ownedCell(
      index,
      x + Math.sign(drawn.x - x),
      y + Math.sign(drawn.y - y)
    );
    mask[index * 2] = head;
    if (from !== head) mask[index * 2 + 1] = from;
  }
}

// Restore the integer cells covered by the animated tips on the main field.
// The radar uses solid fills, so it can reuse the rest of each path verbatim.
function radarShapes(
  shapes: readonly TrailShape[],
  masked: Int32Array,
  width: number
) {
  assert.positiveInteger(width, 'trail radar width must be a positive integer');
  const radar: TrailShape[] = [];
  for (const [index, shape] of shapes.entries()) {
    let d = shape.d;
    for (let i = index * 2; i < index * 2 + 2; i++) {
      const at = masked[i] ?? -1;
      if (at >= 0) d += `M${at % width} ${Math.floor(at / width)}h1v1h-1z`;
    }
    radar.push(d === shape.d ? shape : { d, count: shape.count });
  }
  return radar;
}

// Each arena owns its two tiny masks. Fractional movement changes the tip
// rectangle but neither of its endpoints, so all SVG paths stay intact.
export function createTrailGeometry() {
  const masked = new Int32Array(OWNERS * 2);
  const next = new Int32Array(masked.length);
  let previous:
    | { cells: string; width: number; height: number; trails: PreparedTrails }
    | undefined;
  return (
    cells: string,
    width: number,
    height: number,
    riders: readonly Indexed[]
  ): PreparedTrails => {
    assert.positiveInteger(
      width,
      'trail arena width must be a positive integer'
    );
    maskHeads(next, cells, riders, width, height);
    if (
      previous?.cells === cells &&
      previous.width === width &&
      previous.height === height &&
      next.every((at, index) => at === masked[index])
    )
      return previous.trails;
    masked.set(next);
    const shapes = trailShapes(cells, width, height, masked);
    const trails = { shapes, radar: radarShapes(shapes, masked, width) };
    previous = { cells, width, height, trails };
    return trails;
  };
}

export function trailShapes(
  cells: string,
  width: number,
  height: number,
  masked?: Int32Array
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
  function hidden(at: number, rider: number) {
    return masked && (masked[2 * rider] === at || masked[2 * rider + 1] === at);
  }
  const counts = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    let start = 0;
    let current = -1;
    for (let x = 0; x <= width; x++) {
      const at = y * width + x;
      const rider = x < width ? owner(cells.charCodeAt(at)) : -1;
      if (rider >= 0) counts[rider] = (counts[rider] ?? 0) + 1;
      const next = rider >= 0 && hidden(at, rider) ? -1 : rider;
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
