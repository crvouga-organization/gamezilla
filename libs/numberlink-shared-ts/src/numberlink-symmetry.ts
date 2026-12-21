import { present } from '@pkgs/assert-root-shared-ts/present';
import type { NumberlinkNotation } from './numberlink-notation';
import type { NumberlinkRecord } from './numberlink-notation-records';
import type { Cell, GateDirection } from './numberlink-types';

function transformGateDir(dir: GateDirection, turn: number): GateDirection {
  let d = dir;
  if (turn >= 4) {
    const swapped: Record<GateDirection, GateDirection> = {
      n: 'w',
      w: 'n',
      s: 'e',
      e: 's',
    };
    d = swapped[d];
  }
  if (turn & 1) d = d === 'e' ? 'w' : d === 'w' ? 'e' : d;
  if (turn & 2) d = d === 'n' ? 's' : d === 's' ? 'n' : d;
  return d;
}

function transformRecord(
  record: NumberlinkRecord,
  turn: number,
  move: (cell: Cell) => Cell
): NumberlinkRecord {
  if (record.kind === 'wrap' && turn >= 4) {
    if (record.value === 'x') return { kind: 'wrap', value: 'y' };
    if (record.value === 'y') return { kind: 'wrap', value: 'x' };
  }
  if (record.kind === 'gate') {
    return {
      kind: 'gate',
      gates: record.gates
        .map((g) => ({
          cell: move(g.cell),
          direction: transformGateDir(g.direction, turn),
        }))
        .sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x),
    };
  }
  if (record.kind === 'lock') {
    return {
      kind: 'lock',
      locks: record.locks.map((l) => ({ ...l, cell: move(l.cell) })),
    };
  }
  return record;
}

export function numberlinkSymmetryKey(notation: NumberlinkNotation): string {
  const keys = Array.from({ length: 8 }, (_, turn) => {
    const swap = turn >= 4;
    const width = swap ? notation.height : notation.width;
    const height = swap ? notation.width : notation.height;
    const move = ({ x, y }: { x: number; y: number }) => {
      const [a, b] = swap ? [y, x] : [x, y];
      return {
        x: turn & 1 ? width - 1 - a : a,
        y: turn & 2 ? height - 1 - b : b,
      };
    };
    const ends = notation.pairs
      .map((pair) =>
        pair.endpoints.map(move).sort((p, q) => p.y - q.y || p.x - q.x)
      )
      .sort(
        (p, q) =>
          present(p[0], 'p[0]').y - present(q[0], 'q[0]').y ||
          present(p[0], 'p[0]').x - present(q[0], 'q[0]').x
      );
    const records = notation.records.map((record) =>
      transformRecord(record, turn, move)
    );
    return JSON.stringify([width, height, ends, records]);
  });
  const sorted = [...keys].sort();
  return present(sorted[0], 'canonical symmetry key');
}
