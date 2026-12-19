import { cellCoordinates } from '@libs/battleship-shared-ts/battleship-board';
import {
  type BattleshipPosition,
  untargetedCells,
} from '@libs/battleship-shared-ts/battleship-position';
import {
  isSalvo,
  POWERS,
  type Power,
  type Round,
  roundCells,
  roundProposal,
} from '@libs/battleship-shared-ts/battleship-rounds';
import {
  salvoProposal,
  salvoShotCount,
} from '@libs/battleship-shared-ts/battleship-salvo';
import { t } from '@lingui/core/macro';
import type { SalvoState } from '@pkgs/battleship-board-client-ts/encounter';
import type { Water } from '@pkgs/battleship-board-client-ts/waters';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { createMemo, createSignal } from 'solid-js';

export type AimRound = Exclude<Round, 'salvo'>;

function direction(anchor: string, cell: string): AimRound | null {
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

function label(round: AimRound) {
  return { single: t`Single`, row: t`Row`, column: t`Column`, pulse: t`Pulse` }[
    round
  ];
}

export function createRoundAim(input: {
  enabled: () => boolean;
  spent: () => readonly Power[];
  reset: () => void;
  start: (cell: string, round: AimRound) => void;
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
        report: 'water' as const,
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
  round: AimRound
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
  return cells.map((cell) =>
    footprint.includes(cell.id) ? { ...cell, proposal: 'single' } : cell
  );
}

export function markSalvo(
  cells: readonly Water[],
  staged: readonly string[],
  needed: number
): readonly Water[] {
  if (staged.length === 0) return cells;
  const orders = new Map(staged.map((cell, index) => [cell, index + 1]));
  return cells.map((cell) => {
    const order = orders.get(cell.id);
    if (order === undefined) return cell;
    const coord = cell.id.toUpperCase();
    return {
      ...cell,
      salvoOrder: order,
      label: t`${coord}: salvo target ${order} of ${needed}, tap to remove`,
    };
  });
}

function createSalvoFiring(props: GameBoardProps) {
  const [firingState, setFiringState] = createSignal<{
    readonly position: string;
    readonly syncKey: number;
  } | null>(null);
  return {
    firing: (): boolean => {
      const state = firingState();
      return (
        state !== null &&
        state.position === props.position &&
        state.syncKey === props.syncKey
      );
    },
    start: (targets: readonly string[]): void => {
      setFiringState({ position: props.position, syncKey: props.syncKey });
      props.onAction(salvoProposal(targets));
    },
  };
}

function toggleSalvoTarget(
  current: readonly string[],
  cell: string,
  needed: number,
  cues: ReturnType<typeof useGameCuePort>
): readonly string[] {
  if (current.includes(cell)) {
    cues.feel?.('deselect');
    return current.filter((at) => at !== cell);
  }
  if (current.length >= needed) {
    cues.play('refused');
    return current;
  }
  cues.play('sonar-ping');
  return [...current, cell];
}

export function createSalvoStaging(
  props: GameBoardProps,
  battle: () => BattleshipPosition,
  interactive: () => boolean
) {
  const cues = useGameCuePort();
  const needed = createMemo(() => {
    const game = battle();
    return isSalvo(game.mode) && game.winner === null
      ? salvoShotCount(game, untargetedCells(game).length)
      : 0;
  });
  const active = createMemo(
    () => interactive() && isSalvo(battle().mode) && needed() > 1
  );
  const resetKey = createMemo(
    () => `${props.position}\0${props.syncKey}\0${props.orientation}`
  );
  const [staged, setStaged] = createSignal<readonly string[]>(() => {
    resetKey();
    return [];
  });
  const submission = createSalvoFiring(props);
  const toggle = (cell: string): void => {
    if (!active() || submission.firing()) return;
    setStaged(toggleSalvoTarget(staged(), cell, needed(), cues));
  };
  const clear = (): void => {
    if (staged().length === 0) return;
    setStaged([]);
    cues.feel?.('deselect');
  };
  const fire = (): void => {
    if (!active() || submission.firing() || staged().length !== needed())
      return;
    submission.start(staged());
  };
  const state = createMemo<SalvoState | undefined>(() =>
    active()
      ? {
          needed: needed(),
          staged: staged(),
          firing: submission.firing(),
          fire,
          clear,
        }
      : undefined
  );
  return {
    active,
    needed,
    staged,
    firing: submission.firing,
    toggle,
    clear,
    state,
  };
}

export function createAim(props: GameBoardProps, round: () => AimRound) {
  const [pending, setPending] = createSignal<{
    readonly cell: string;
    readonly position: string;
    readonly syncKey: number;
  } | null>(null);
  return {
    aiming: (): string | null => {
      const current = pending();
      return current !== null &&
        current.position === props.position &&
        current.syncKey === props.syncKey
        ? current.cell
        : null;
    },
    fire: (cell: string): void => {
      setPending({ cell, position: props.position, syncKey: props.syncKey });
      props.onAction(roundProposal(round(), cell));
    },
  };
}
