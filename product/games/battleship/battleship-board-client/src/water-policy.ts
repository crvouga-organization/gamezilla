import type { CellGridCell } from '@product/game-board-ui-client/cell-grid-board';
import { type Accessor, createMemo } from 'solid-js';

export type Boundary = 'top' | 'bottom' | 'left' | 'right';
type Round = 'single' | 'row' | 'column' | 'pulse' | 'radar';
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
  readonly density?: number;
  readonly cleared?: boolean;
  readonly powerDrop?: boolean;
  readonly opponentAim?: boolean;
  readonly premove?: boolean;
  readonly salvoOrder?: number | undefined;
  readonly edges?: readonly Boundary[] | undefined;
  readonly previewEdges?: readonly Boundary[] | undefined;
  readonly proposal?: Round | 'valid' | 'invalid';
};

const marks = { single: '◎', row: '↔', column: '↕', pulse: '✚', radar: '◉' };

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
  const { proposal, report, salvoOrder } = cell;
  const mark = reportMarks[report];
  if (salvoOrder !== undefined)
    return {
      glyph: String(salvoOrder),
      tone: 'open',
      emphasis: 'preview',
    } as const;
  if (proposal === 'invalid')
    return { glyph: '⊘', tone: 'alert', emphasis: 'refused' } as const;
  if (proposal === 'valid')
    return { ...mark, glyph: mark.glyph || '+', emphasis: 'preview' } as const;
  if (proposal)
    return {
      glyph: marks[proposal],
      tone: 'open',
      emphasis: 'preview',
    } as const;
  return waterMark(cell);
}

function waterMark(cell: Water) {
  const report = cell.report;
  const mark = reportMarks[report];
  if (report === 'pending') return { ...mark, emphasis: 'pending' } as const;
  if (cell.powerDrop) return { glyph: '?', tone: mark.tone } as const;
  if (cell.density !== undefined)
    return {
      glyph: ['', '∙', '•', '●', '⬤'][cell.density] ?? '',
      tone: 'open',
    } as const;
  if (cell.cleared) return { glyph: '·', tone: 'quiet' } as const;
  if (cell.recent) return { ...mark, emphasis: 'recent' } as const;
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
    const showsDrop =
      cell.powerDrop === true &&
      cell.proposal === undefined &&
      cell.salvoOrder === undefined &&
      cell.report !== 'pending';
    const rendered: CellGridCell = {
      id: cell.id,
      label: cell.label,
      enabled: cell.enabled,
      edges: cell.edges,
      previewEdges: cell.previewEdges,
      outlined: cell.selected,
      arrivingShot: cell[arrival],
      ...(showsDrop ? { powerDrop: true } : {}),
      ...(cell.opponentAim === true ? { opponentAim: true } : {}),
      ...(cell.premove === true ? { premove: true } : {}),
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
