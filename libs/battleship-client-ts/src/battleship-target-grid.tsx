import {
  cellCoordinates,
  cellLabel,
} from '@libs/battleship-shared-ts/battleship-board';
import {
  type BattleshipPosition,
  untargetedCells,
} from '@libs/battleship-shared-ts/battleship-position';
import {
  hasPowers,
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
import { radarArea } from '@libs/battleship-shared-ts/battleship-spacing';
import { t } from '@lingui/core/macro';
import type { SalvoState } from '@pkgs/battleship-board-client-ts/encounter';
import type { Water } from '@pkgs/battleship-board-client-ts/waters';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@pkgs/clock-client-ts/solid';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { requireTwoPlayerSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';

function firedCells(cells: readonly Water[]) {
  return new Set(
    cells
      .filter((cell) => cell.report !== 'water' && cell.report !== 'pending')
      .map((cell) => cell.id)
  );
}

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

export function roundName(round: Round) {
  return {
    single: t`Single`,
    row: t`Row`,
    column: t`Column`,
    pulse: t`Pulse`,
    radar: t`Radar 3×3`,
    salvo: t`Salvo`,
  }[round];
}

function choiceLabel(
  round: AimRound,
  origin: string,
  cell: string,
  cells: readonly string[]
) {
  const at = cellLabel(origin);
  if (round === 'single')
    return t`Single at ${at}. Use arrow keys to explore powers or Escape to cancel.`;
  const name = roundName(round);
  const location = cellLabel(cell);
  const targets = cells.map(cellLabel).join(', ');
  return t`${location}: ${name} at ${at}. Targets ${targets}.`;
}

function patternChoices(spent: readonly Power[]) {
  return POWERS.filter((p) => p !== 'radar')
    .filter((power) => !spent.includes(power))
    .map((power) => ({
      id: power,
      name: roundName(power),
    }));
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
    input.enabled() &&
    POWERS.some((p) => p !== 'radar' && !input.spent().includes(p));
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
  const decorate = (cells: readonly Water[], mode?: string) => {
    const origin = anchor();
    if (!origin) return cells;
    const fired = firedCells(cells);
    return cells.map((cell) => {
      const round = choice(origin, cell.id);
      if (!round) return cell;
      const targets = roundCells(round, origin, fired, mode);
      return {
        ...cell,
        enabled: true,
        report: 'water' as const,
        proposal: round,
        label: choiceLabel(round, origin, cell.id, targets),
      };
    });
  };
  const choices = () =>
    available() ? patternChoices(input.spent()) : undefined;
  return { anchor, aim, cancel, decorate, choices };
}

export function markAim(
  cells: readonly Water[],
  target: string | null,
  round: AimRound,
  mode?: string
): readonly Water[] {
  if (target === null) return cells;
  const footprint =
    round === 'radar'
      ? radarArea(target, mode)
      : roundCells(round, target, firedCells(cells), mode);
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

function createSalvoFiring(board: GameBoardProps) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const [firingState, setFiringState] = createSignal<{
    readonly position: string;
    readonly syncKey: number;
  } | null>(null);
  let generation = 0;
  let stop = (): void => undefined;
  const cancel = (): void => {
    generation += 1;
    stop();
    stop = () => undefined;
  };
  onCleanup(cancel);
  createEffect(
    () => `${board.position}\0${board.syncKey}`,
    (next, previous) => {
      if (previous !== undefined && next !== previous) cancel();
    }
  );
  return {
    firing: (): boolean => {
      const state = firingState();
      return (
        state !== null &&
        state.position === board.position &&
        state.syncKey === board.syncKey
      );
    },
    start: (targets: readonly string[]): void => {
      const state = { position: board.position, syncKey: board.syncKey };
      const proposal = salvoProposal(targets);
      setFiringState(state);
      cancel();
      if (!frame?.synchronizedWithPaint || timers === undefined) {
        board.onAction(proposal);
        return;
      }
      const expected = generation;
      stop = afterPaint(frame, timers, () => {
        stop = () => undefined;
        if (generation === expected) board.onAction(proposal);
      });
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

function createSalvoTargets(needed: () => number, resetKey: () => string) {
  const cues = useGameCuePort();
  const [staged, setStaged] = createSignal<readonly string[]>(() => {
    resetKey();
    return [];
  });
  const [full, setFull] = createSignal(() => {
    staged();
    return false;
  });
  const toggle = (cell: string): void => {
    setFull(staged().length >= needed() && !staged().includes(cell));
    setStaged(toggleSalvoTarget(staged(), cell, needed(), cues));
  };
  const clear = (): void => {
    if (staged().length === 0) return;
    setStaged([]);
    cues.feel?.('deselect');
  };
  return { staged, full, toggle, clear };
}

export function createSalvoStaging(
  props: GameBoardProps,
  battle: () => BattleshipPosition,
  interactive: () => boolean
) {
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
  const targets = createSalvoTargets(needed, resetKey);
  const { staged } = targets;
  const submission = createSalvoFiring(props);
  const toggle = (cell: string): void => {
    if (!active() || submission.firing()) return;
    targets.toggle(cell);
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
          full: targets.full(),
          fire,
          clear: targets.clear,
        }
      : undefined
  );
  return {
    active,
    needed,
    staged,
    firing: submission.firing,
    toggle,
    clear: targets.clear,
    state,
  };
}

export function createAim(board: GameBoardProps, round: () => AimRound) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  const [pending, setPending] = createSignal<{
    readonly cell: string;
    readonly position: string;
    readonly syncKey: number;
  } | null>(null);
  let generation = 0;
  let stop = (): void => undefined;
  const cancel = (): void => {
    generation += 1;
    stop();
    stop = () => undefined;
  };
  onCleanup(cancel);
  createEffect(
    () => `${board.position}\0${board.syncKey}`,
    (next, previous) => {
      if (previous !== undefined && next !== previous) cancel();
    }
  );
  return {
    aiming: (): string | null => {
      const current = pending();
      return current !== null &&
        current.position === board.position &&
        current.syncKey === board.syncKey
        ? current.cell
        : null;
    },
    fire: (cell: string): void => {
      const state = { cell, position: board.position, syncKey: board.syncKey };
      const proposal = roundProposal(round(), cell);
      setPending(state);
      cancel();
      if (!frame?.synchronizedWithPaint || timers === undefined) {
        board.onAction(proposal);
        return;
      }
      const expected = generation;
      stop = afterPaint(frame, timers, () => {
        stop = () => undefined;
        if (generation === expected) board.onAction(proposal);
      });
    },
  };
}
export function createRoundSelection(
  props: GameBoardProps,
  battle: () => BattleshipPosition
) {
  const [selected, setSelected] = createSignal<AimRound>('single');
  const spent = createMemo(
    () => battle().spent?.[requireTwoPlayerSide(props.orientation)] ?? []
  );
  const round = (): AimRound => {
    const picked = selected();
    return picked !== 'single' &&
      hasPowers(battle().mode) &&
      !spent().includes(picked)
      ? picked
      : 'single';
  };
  return { round, spent, setSelected };
}

export function createShotQueue(
  props: GameBoardProps,
  battle: () => BattleshipPosition,
  interactive: () => boolean,
  onLockOn: (cell: string) => void
) {
  const cues = useGameCuePort();
  const queueable = createMemo(
    () =>
      props.setup !== null &&
      !isSalvo(battle().mode) &&
      !interactive() &&
      battle().winner === null &&
      battle().turn !== requireTwoPlayerSide(props.orientation)
  );
  const [queued, setQueued] = createSignal<string | null>(null);
  const fired = (cell: string): boolean =>
    battle().shots[requireTwoPlayerSide(props.orientation)].some(
      (shot) => shot.cell === cell
    );
  createEffect(
    () => ({ live: interactive(), over: battle().winner !== null }),
    ({ live, over }) =>
      untrack(() => {
        const next = queued();
        if (over) setQueued(null);
        if (!live || next === null) return;
        setQueued(null);
        if (!fired(next)) onLockOn(next);
      })
  );
  return {
    queueable,
    queued: (): string | null => (queueable() ? queued() : null),
    toggle: (cell: string): void => {
      if (!queueable() || fired(cell)) return;
      const next = queued() === cell ? null : cell;
      setQueued(next);
      cues.feel?.(next === null ? 'deselect' : 'select');
    },
    clear: (): void => {
      setQueued(null);
    },
  };
}

export function createTactics(
  props: GameBoardProps,
  battle: () => BattleshipPosition,
  interactive: () => boolean,
  spent: () => readonly Power[]
) {
  const [armed, setArmed] = createSignal<Power | null>(() => {
    void props.position;
    void props.syncKey;
    void props.orientation;
    return null;
  });
  const scan = createMemo(() =>
    battle().shots[requireTwoPlayerSide(props.orientation)].find(
      (shot) => shot.contacts !== undefined
    )
  );
  const controls = (reset: () => void, clear: () => void, busy: boolean) => (
    <>
      <Show when={hasPowers(battle().mode) && interactive()}>
        <For each={POWERS.filter((power) => !spent().includes(power))}>
          {(power) => (
            <Action
              purpose="alternative"
              label={
                armed() === power
                  ? t`Cancel ${roundName(power)}`
                  : roundName(power)
              }
              disabled={busy}
              dataSet={{ testid: `${props.testId}-power-${power}` }}
              run={() => {
                reset();
                clear();
                setArmed(armed() === power ? null : power);
              }}
            />
          )}
        </For>
        <Show when={armed() === 'radar'}>
          <Narrative
            purpose="guidance"
            update="event"
          >{t`Fire once and count occupied cells in a 3×3 area. This uses your turn.`}</Narrative>
        </Show>
      </Show>
      <Show when={!battle().winner && scan()}>
        {(shot) => (
          <Narrative
            purpose="guidance"
            update="event"
            liveValue
          >{t`Radar at ${shot().cell.toUpperCase()} · Ships in ${shot().contacts} of ${radarArea(shot().cell, battle().mode).length}`}</Narrative>
        )}
      </Show>
    </>
  );
  return { armed, controls };
}
