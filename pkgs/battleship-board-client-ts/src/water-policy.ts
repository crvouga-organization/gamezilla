import type { CellGridCell } from '@pkgs/game-board-ui-client-ts/cell-grid-board';
import { type Accessor, createMemo } from 'solid-js';

export type Boundary = 'top' | 'bottom' | 'left' | 'right';
type Round = 'single' | 'row' | 'column' | 'pulse';
type Report = 'water' | 'miss' | 'hit' | 'sunk' | 'ship' | 'pending';
export type PlacementCommand = 'select' | 'rotate' | 'remove';

const arrival = Symbol('arrival');
export type Water = {
  readonly [arrival]?: true;
  readonly id: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly report: Report;
  readonly recent?: boolean;
  readonly selected?: boolean;
  readonly suggested?: boolean;
  readonly queued?: boolean;
  readonly edges?: readonly Boundary[] | undefined;
  readonly previewEdges?: readonly Boundary[] | undefined;
  readonly proposal?: Round | 'queued' | 'valid' | 'invalid';
};

const marks = {
  single: '◎',
  row: '↔',
  column: '↕',
  pulse: '✚',
  queued: '◇',
};

export function roundInstruction(round: Round, instruction: string) {
  return marks[round] + ' ' + instruction;
}

export const reportMarks = {
  water: { glyph: '', tone: 'open' },
  pending: { glyph: marks.single, tone: 'open' },
  ship: { glyph: '■', tone: 'occupied' },
  miss: { glyph: '○', tone: 'quiet' },
  hit: { glyph: '✕', tone: 'alert' },
  sunk: { glyph: '✖', tone: 'critical', outlined: true },
} as const satisfies Record<
  Report,
  Pick<CellGridCell, 'glyph' | 'tone' | 'outlined'>
>;

function plan(cell: Water) {
  const { proposal, report, queued } = cell;
  const mark = reportMarks[report];
  const queueMark =
    queued || proposal === 'queued' ? ({ identity: 'two' } as const) : {};
  if (proposal === 'invalid')
    return { glyph: '⊘', tone: 'alert', emphasis: 'refused' } as const;
  if (proposal === 'valid')
    return { ...mark, glyph: mark.glyph || '+', emphasis: 'preview' } as const;
  if (proposal) {
    if (report !== 'water') {
      return { ...mark, emphasis: 'preview', ...queueMark } as const;
    }
    return {
      glyph: marks[proposal],
      tone: 'open',
      emphasis: 'preview',
      ...queueMark,
    } as const;
  }
  if (cell.recent) return { ...mark, emphasis: 'recent' } as const;
  if (report === 'pending') return { ...mark, emphasis: 'pending' } as const;
  return mark;
}

function isArrival(cell: Water, previous: Water | undefined) {
  return (
    cell.recent &&
    previous?.id === cell.id &&
    (previous[arrival] === true ||
      previous.report === 'water' ||
      previous.report === 'ship' ||
      previous.report === 'pending')
  );
}

export function useShotHistory(
  read: Accessor<readonly Water[]>,
  playback: Accessor<boolean>
) {
  return createMemo<readonly Water[]>((previous) => {
    const cells = read();
    if (!playback() || !previous) return cells;
    return cells.map((cell, i) => {
      if (!isArrival(cell, previous[i])) return cell;
      return { ...cell, [arrival]: true as const };
    });
  });
}

export function createWaterRenderer() {
  const records = new WeakMap<Water, CellGridCell>();
  return (cell: Water): CellGridCell => {
    const saved = records.get(cell);
    if (saved) return saved;
    const rendered: CellGridCell = {
      id: cell.id,
      label: cell.label,
      enabled: cell.enabled,
      edges: cell.edges,
      previewEdges: cell.previewEdges,
      outlined: cell.selected,
      goal: cell.suggested === true,
      arrivingShot: cell[arrival],
      ...plan(cell),
    };
    records.set(cell, rendered);
    return rendered;
  };
}

export function placementCommand(key: string): PlacementCommand | undefined {
  if (key === ' ') return 'select';
  if (key.toLowerCase() === 'r') return 'rotate';
  if (key === 'Delete') return 'remove';
  return undefined;
}
