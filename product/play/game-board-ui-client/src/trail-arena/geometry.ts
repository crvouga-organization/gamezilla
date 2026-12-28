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

export function createTrailGeometry() {
  const masked = new Int32Array(OWNERS * 2);
  const next = new Int32Array(masked.length);
  function maskHeads(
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

    next.fill(-1);
    for (const { index, x, y, drawn } of riders) {
      if (!drawn) continue;
      const head = ownedCell(index, x, y);
      const from = ownedCell(
        index,
        x + Math.sign(drawn.x - x),
        y + Math.sign(drawn.y - y)
      );
      next[index * 2] = head;
      if (from !== head) next[index * 2 + 1] = from;
    }
  }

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
    maskHeads(cells, riders, width, height);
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

type SpanBuffers = {
  readonly colEnd: Int32Array;
  readonly colBottom: Int32Array;
  readonly colRider: Int32Array;
  readonly colSlot: Int32Array;
  readonly xs: number[][];
  readonly ys: number[][];
  readonly ends: number[][];
  readonly bottoms: number[][];
};

function createSpanBuffers(width: number): SpanBuffers {
  const colRider = new Int32Array(width);
  colRider.fill(-1);
  return {
    colEnd: new Int32Array(width),
    colBottom: new Int32Array(width),
    colRider,
    colSlot: new Int32Array(width),
    xs: [[], [], [], []],
    ys: [[], [], [], []],
    ends: [[], [], [], []],
    bottoms: [[], [], [], []],
  };
}

function appendTrailSpan(
  buffers: SpanBuffers,
  span: {
    readonly rider: number;
    readonly x: number;
    readonly end: number;
    readonly y: number;
  }
) {
  const { rider, x, end, y } = span;
  if (
    buffers.colRider[x] === rider &&
    buffers.colBottom[x] === y &&
    buffers.colEnd[x] === end
  ) {
    const slot = buffers.colSlot[x] ?? 0;
    const riderBottoms = buffers.bottoms[rider];
    if (riderBottoms) riderBottoms[slot] = y + 1;
    buffers.colBottom[x] = y + 1;
    return;
  }
  const riderXs = buffers.xs[rider];
  const riderYs = buffers.ys[rider];
  const riderEnds = buffers.ends[rider];
  const riderBottoms = buffers.bottoms[rider];
  if (!riderXs || !riderYs || !riderEnds || !riderBottoms) return;
  const slot = riderXs.length;
  riderXs.push(x);
  riderYs.push(y);
  riderEnds.push(end);
  riderBottoms.push(y + 1);
  buffers.colEnd[x] = end;
  buffers.colBottom[x] = y + 1;
  buffers.colRider[x] = rider;
  buffers.colSlot[x] = slot;
}

function isMaskedCell(
  masked: Int32Array | undefined,
  rider: number,
  at: number
): boolean {
  return (
    masked !== undefined &&
    (masked[2 * rider] === at || masked[2 * rider + 1] === at)
  );
}

function riderPathD(buffers: SpanBuffers, rider: number): string {
  const riderXs = buffers.xs[rider];
  const riderYs = buffers.ys[rider];
  const riderEnds = buffers.ends[rider];
  const riderBottoms = buffers.bottoms[rider];
  if (!riderXs || !riderYs || !riderEnds || !riderBottoms) return '';
  let d = '';
  for (let i = 0; i < riderXs.length; i++) {
    const rx = riderXs[i] ?? 0;
    const ry = riderYs[i] ?? 0;
    const re = riderEnds[i] ?? 0;
    const rb = riderBottoms[i] ?? 0;
    d += `M${rx} ${ry}h${re - rx}v${rb - ry}h${rx - re}z`;
  }
  return d;
}

function buildTrailPaths(
  buffers: SpanBuffers,
  counts: readonly number[]
): readonly TrailShape[] {
  const result: TrailShape[] = [];
  for (let rider = 0; rider < OWNERS; rider++) {
    result.push({
      d: riderPathD(buffers, rider),
      count: counts[rider] ?? 0,
    });
  }
  return result;
}

export function trailShapes(
  cells: string,
  width: number,
  height: number,
  masked?: Int32Array
): readonly TrailShape[] {
  const buffers = createSpanBuffers(width);
  const counts = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    let start = 0;
    let current = -1;
    for (let x = 0; x <= width; x++) {
      const at = rowOffset + x;
      const rider = x < width ? owner(cells.charCodeAt(at)) : -1;
      if (rider >= 0) counts[rider] = (counts[rider] ?? 0) + 1;
      const next = rider >= 0 && isMaskedCell(masked, rider, at) ? -1 : rider;
      if (next === current) continue;
      if (current >= 0)
        appendTrailSpan(buffers, { rider: current, x: start, end: x, y });
      start = x;
      current = next;
    }
  }
  return buildTrailPaths(buffers, counts);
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
