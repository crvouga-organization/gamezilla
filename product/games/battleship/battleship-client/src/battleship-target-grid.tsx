import { t } from '@lingui/core/macro';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { requireTwoPlayerSide } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { SalvoState } from '@product/battleship-board-client/encounter';
import type { Water } from '@product/battleship-board-client/waters';
import {
  cellCoordinates,
  cellLabel,
} from '@product/battleship-shared/battleship-grid';
import {
  availablePowers,
  type BattleshipPosition,
  untargetedCells,
} from '@product/battleship-shared/battleship-position';
import {
  hasPowers,
  isSalvo,
  type Power,
  type Round,
  roundCells,
  roundProposal,
} from '@product/battleship-shared/battleship-rounds';
import {
  hasDrops,
  salvoProposal,
  salvoShotCount,
} from '@product/battleship-shared/battleship-salvo';
import { radarArea } from '@product/battleship-shared/battleship-spacing';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import {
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

function patternChoices(powers: readonly Power[]) {
  return powers
    .filter((power) => power !== 'radar')
    .map((power) => ({
      id: power,
      name: roundName(power),
    }));
}
export function createRoundAim(input: {
  enabled: () => boolean;
  powers: () => readonly Power[];
  reset: () => void;
  start: (cell: string, round: AimRound) => void;
  sync: () => unknown;
}) {
  const [anchor, setAnchor] = createSteadySignal(
    input.sync,
    (): string | null => null
  );
  const available = () =>
    input.enabled() && input.powers().some((p) => p !== 'radar');
  const choice = (origin: string, cell: string) => {
    const round = direction(origin, cell);
    return round && round !== 'single' && !input.powers().includes(round)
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
    available() ? patternChoices(input.powers()) : undefined;
  return { anchor, aim, cancel, decorate, choices };
}

export function markAim(
  cells: readonly Water[],
  target: string | null,
  round: AimRound,
  mode?: string,
  premove = false
): readonly Water[] {
  if (target === null) return cells;
  const footprint =
    round === 'radar'
      ? radarArea(target, mode)
      : roundCells(round, target, firedCells(cells), mode);
  return cells.map((cell) =>
    footprint.includes(cell.id)
      ? {
          ...cell,
          proposal: 'single',
          ...(premove ? { premove: true } : {}),
        }
      : cell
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

function useDeferredAction(source: GameBoardProps) {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  let generation = 0;
  let stopCommit = (): void => undefined;
  const cancel = (): void => {
    generation += 1;
    stopCommit();
    stopCommit = () => undefined;
  };
  onCleanup(cancel);
  createSteadyEffect(() => [source.position, source.syncKey], cancel);
  const deliver = (proposal: string): void => {
    source.onAction(proposal);
  };
  return (proposal: string): void => {
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      deliver(proposal);
      return;
    }
    cancel();
    const expected = generation;
    stopCommit = afterPaint(frame, timers, () => {
      stopCommit = () => undefined;
      if (generation === expected) deliver(proposal);
    });
  };
}

function createSalvoFiring(props: GameBoardProps) {
  const commitAction = useDeferredAction(props);
  const [firingState, setFiringState] = createSignal<{
    readonly position: string;
    readonly syncKey: number;
  } | null>(null);
  const firing = (): boolean => {
    const state = firingState();
    return (
      state !== null &&
      state.position === props.position &&
      state.syncKey === props.syncKey
    );
  };
  return {
    firing,
    start: (targets: readonly string[]): void => {
      setFiringState({ position: props.position, syncKey: props.syncKey });
      commitAction(salvoProposal(targets));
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
  const [staged, setStaged] = createSteadySignal(
    resetKey,
    (): readonly string[] => []
  );
  const [full, setFull] = createSteadySignal(staged, () => false);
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

export function createAim(props: GameBoardProps, round: () => AimRound) {
  const commitAction = useDeferredAction(props);
  const [pending, setPending] = createSignal<{
    readonly cell: string;
    readonly position: string;
    readonly syncKey: number;
  } | null>(null);
  const aiming = (): string | null => {
    const current = pending();
    return current !== null &&
      current.position === props.position &&
      current.syncKey === props.syncKey
      ? current.cell
      : null;
  };
  return {
    aiming,
    fire: (cell: string): void => {
      setPending({ cell, position: props.position, syncKey: props.syncKey });
      commitAction(roundProposal(round(), cell));
    },
  };
}
export function createRoundSelection(
  props: GameBoardProps,
  battle: () => BattleshipPosition
) {
  const [selected, setSelected] = createSignal<AimRound>('single');
  const powers = createMemo(() =>
    availablePowers(battle(), requireTwoPlayerSide(props.orientation))
  );
  const round = (): AimRound => {
    const picked = selected();
    return picked !== 'single' && powers().includes(picked) ? picked : 'single';
  };
  return { round, powers, setSelected };
}

export function battleshipOver(
  props: Pick<GameBoardProps, 'finalPosition'>,
  battle: Pick<BattleshipPosition, 'winner'>
): boolean {
  return props.finalPosition !== undefined || battle.winner !== null;
}

export function createShotQueue(
  props: GameBoardProps,
  battle: () => BattleshipPosition,
  interactive: () => boolean,
  onLockOn: (cell: string) => void,
  readyToLock: () => boolean = interactive
) {
  const cues = useGameCuePort();
  const queueable = createMemo(
    () =>
      props.setup !== null &&
      !isSalvo(battle().mode) &&
      !interactive() &&
      !battleshipOver(props, battle()) &&
      battle().turn !== requireTwoPlayerSide(props.orientation)
  );
  const [queued, setQueued] = createSignal<string | null>(null);
  const fired = (cell: string): boolean =>
    battle().shots[requireTwoPlayerSide(props.orientation)].some(
      (shot) => shot.cell === cell
    );
  createSteadyEffect(
    () => ({
      live: interactive() && readyToLock(),
      over: battleshipOver(props, battle()),
    }),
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
    queued: (): string | null =>
      !battleshipOver(props, battle()) && !(interactive() && readyToLock())
        ? queued()
        : null,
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

function TacticsGuidance(props: {
  readonly mode: BattleshipPosition['mode'];
  readonly testId: string;
  readonly armed: Power | null;
  readonly powersCount: number;
  readonly drop: string | null;
}) {
  return (
    <>
      <Show
        when={hasDrops(props.mode) && props.powersCount === 0 && props.drop}
      >
        {(cell) => (
          <Narrative
            purpose="guidance"
            update="event"
            dataSet={{ testid: `${props.testId}-drop-hint` }}
          >{t`Shoot ? at ${cell().toUpperCase()} for a random power-up.`}</Narrative>
        )}
      </Show>
      <Show when={props.armed === 'radar'}>
        <Narrative
          purpose="guidance"
          update="event"
        >{t`Fire once and count occupied cells in a 3×3 area. This uses your turn.`}</Narrative>
      </Show>
    </>
  );
}

function PowerActions(props: {
  readonly powers: readonly Power[];
  readonly armed: Power | null;
  readonly busy: boolean;
  readonly testId: string;
  readonly onToggle: (power: Power) => void;
}) {
  return (
    <For each={props.powers}>
      {(power) => (
        <Action
          purpose="alternative"
          label={
            props.armed === power
              ? t`Cancel ${roundName(power)}`
              : roundName(power)
          }
          disabled={props.busy}
          dataSet={{ testid: `${props.testId}-power-${power}` }}
          run={() => props.onToggle(power)}
        />
      )}
    </For>
  );
}

export function createTactics(
  props: GameBoardProps,
  battle: () => BattleshipPosition,
  interactive: () => boolean,
  powers: () => readonly Power[]
) {
  const [armed, setArmed] = createSteadySignal(
    () => [props.position, props.syncKey, props.orientation],
    (): Power | null => null
  );
  const side = () => requireTwoPlayerSide(props.orientation);
  const scan = createMemo(() =>
    battle()
      .shots[side()].filter((shot) => shot.contacts !== undefined)
      .at(-1)
  );
  const controls = (reset: () => void, clear: () => void, busy: boolean) => (
    <>
      <Show when={hasPowers(battle().mode) && interactive()}>
        <PowerActions
          powers={powers()}
          armed={armed()}
          busy={busy}
          testId={props.testId}
          onToggle={(power) => {
            reset();
            clear();
            setArmed(armed() === power ? null : power);
          }}
        />
        <TacticsGuidance
          mode={battle().mode}
          testId={props.testId}
          armed={armed()}
          powersCount={powers().length}
          drop={battle().drops?.[side()] ?? null}
        />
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
