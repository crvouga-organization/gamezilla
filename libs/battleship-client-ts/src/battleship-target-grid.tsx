import { cellCoordinates } from '@libs/battleship-shared-ts/battleship-board';
import {
  POWERS,
  type Power,
  parseProposal,
  type Round,
  roundCells,
} from '@libs/battleship-shared-ts/battleship-rounds';
import { t } from '@lingui/core/macro';
import type { Water } from '@pkgs/battleship-board-client-ts/waters';
import { createSignal } from 'solid-js';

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

function label(round: Round) {
  return { single: t`Single`, row: t`Row`, column: t`Column`, pulse: t`Pulse` }[
    round
  ];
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
    return cells.map((cell) => {
      const round = choice(origin, cell.id);
      if (!round) return cell;
      const name = label(round);
      const at = origin.toUpperCase();
      return {
        ...cell,
        enabled: true,
        proposal: round,
        label: t`${name} at ${at}`,
      };
    });
  };
  const choices = () =>
    POWERS.filter((power) => !input.spent().includes(power)).map((power) => ({
      id: power,
      name: label(power),
    }));
  return { anchor, aim, cancel, decorate, available, choices };
}

export function markAim(
  cells: readonly Water[],
  target: string | null,
  round: Round,
  mode: 'aim' | 'queued' = 'aim'
): readonly Water[] {
  if (target === null) return cells;
  const footprint = roundCells(
    round,
    target,
    new Set(
      cells
        .filter((c) => c.report !== 'water' && c.report !== 'pending')
        .map((c) => c.id)
    )
  );
  const queued = mode === 'queued';
  const proposal = queued && round === 'single' ? 'queued' : round;
  return cells.map((cell) =>
    footprint.includes(cell.id)
      ? { ...cell, proposal, ...(queued ? { queued: true } : {}) }
      : cell
  );
}

export function markSuggested(
  cells: readonly Water[],
  suggested: string | null | undefined
): readonly Water[] {
  if (!suggested) return cells;
  const parsed = parseProposal(suggested);
  if (parsed === null) return cells;
  const targeted = new Set(
    cells
      .filter((c) => c.report !== 'water' && c.report !== 'pending')
      .map((c) => c.id)
  );
  const goalCells = roundCells(parsed.round, parsed.cell, targeted);
  if (goalCells.length === 0) return cells;
  const goalSet = new Set(goalCells);
  return cells.map((cell) =>
    goalSet.has(cell.id) ? { ...cell, suggested: true } : cell
  );
}
