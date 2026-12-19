import {
  cellCoordinates,
  cellLabel,
} from '@libs/battleship-shared-ts/battleship-board';
import {
  POWERS,
  type Power,
  type Round,
  roundCells,
} from '@libs/battleship-shared-ts/battleship-rounds';
import { t } from '@lingui/core/macro';
import type { Water } from '@pkgs/battleship-board-client-ts/waters';
import { createSignal } from 'solid-js';

function firedCells(cells: readonly Water[]) {
  return new Set(
    cells
      .filter((cell) => cell.report !== 'water' && cell.report !== 'pending')
      .map((cell) => cell.id)
  );
}

function direction(anchor: string, cell: string): Round | null {
  const a = cellCoordinates(anchor);
  const b = cellCoordinates(cell);
  if (!a || !b) return null;
  const x = Math.abs(a.column - b.column);
  const y = Math.abs(a.row - b.row);
  if (Math.max(x, y) > 1) return null;
  if (x && y) return 'pulse';
  if (x) return 'row';
  return y ? 'column' : 'single';
}

export function roundName(round: Round) {
  return { single: t`Single`, row: t`Row`, column: t`Column`, pulse: t`Pulse` }[
    round
  ];
}

function choiceLabel(
  round: Round,
  origin: string,
  cell: string,
  fired: ReadonlySet<string>
) {
  const at = cellLabel(origin);
  if (round === 'single')
    return t`Single at ${at}. Use arrow keys to explore powers or Escape to cancel.`;
  const name = roundName(round);
  const location = cellLabel(cell);
  const targets = roundCells(round, origin, fired).map(cellLabel).join(', ');
  return t`${location}: ${name} at ${at}. Targets ${targets}.`;
}

export function createRoundAim(input: {
  enabled: () => boolean;
  spent: () => readonly Power[];
  reset: () => void;
  start: (cell: string, round: Round) => void;
  sync: () => void;
}) {
  const [anchor, setAnchor] = createSignal<string | null>(() => {
    input.sync();
    return null;
  });
  const available = () =>
    input.enabled() && input.spent().length < POWERS.length;
  const choice = (origin: string, cell: string) => {
    const round = direction(origin, cell);
    return round && round !== 'single' && input.spent().includes(round)
      ? null
      : round;
  };
  const cancel = () => {
    setAnchor(null);
    input.reset();
  };
  const aim = (cell: string) => {
    const origin = anchor();
    const selected = origin && choice(origin, cell);
    if (!available()) input.start(cell, 'single');
    else if (origin && selected) {
      setAnchor(null);
      input.start(origin, selected);
    } else {
      input.reset();
      setAnchor(cell);
    }
  };
  const decorate = (cells: readonly Water[]) => {
    const origin = anchor();
    if (!origin) return cells;
    const fired = firedCells(cells);
    return cells.map((cell) => {
      const round = choice(origin, cell.id);
      if (!round) return cell;
      return {
        ...cell,
        enabled: true,
        report: 'water' as const,
        proposal: round,
        label: choiceLabel(round, origin, cell.id, fired),
      };
    });
  };
  const choices = () =>
    POWERS.filter((power) => !input.spent().includes(power)).map((power) => ({
      id: power,
      name: roundName(power),
    }));
  return { anchor, aim, cancel, decorate, available, choices };
}

export function markAim(
  cells: readonly Water[],
  target: string | null,
  round: Round
): readonly Water[] {
  if (target === null) return cells;
  const footprint = roundCells(round, target, firedCells(cells));
  return cells.map((cell) =>
    footprint.includes(cell.id) ? { ...cell, proposal: 'single' } : cell
  );
}
