import { boardFor } from '@libs/battleship-shared-ts/battleship-board';
import { parseFleet } from '@libs/battleship-shared-ts/battleship-fleet';
import {
  BATTLESHIP_PREFIX,
  decodeBattleshipPosition,
  otherSide,
  readBattleshipPosition,
} from '@libs/battleship-shared-ts/battleship-position';
import { hasPowers } from '@libs/battleship-shared-ts/battleship-rounds';
import { clearedHaloForShots } from '@libs/battleship-shared-ts/position-helpers';
import { t } from '@lingui/core/macro';
import {
  FleetEncounter,
  FleetPosition,
  type FleetRosterShip,
} from '@pkgs/battleship-board-client-ts/encounter';
import {
  useShotHistory,
  Waters,
} from '@pkgs/battleship-board-client-ts/waters';
import {
  createTimedValue,
  useClock,
  useTimers,
} from '@pkgs/clock-client-ts/solid';
import {
  useGameAmbience,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameFrameSeat } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { requireTwoPlayerSide } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { useDensityGuide } from './battleship-companion';
import { panelLabels, sideName } from './battleship-copy';
import {
  enemyFleetRoster,
  ownFleetRoster,
  ownShipOverlays,
  sunkTargetShipOverlays,
} from './battleship-fleet-art';
import {
  fleetGridCells,
  reviewFleetCells,
  shotGridCells,
} from './battleship-grid-cells';
import { shotAnimation, useBoardAids } from './battleship-preferences';
import { ShotReview } from './battleship-review';
import { useBattleReview } from './battleship-status';
import {
  createAim,
  createRoundAim,
  createRoundSelection,
  createSalvoStaging,
  createShotQueue,
  createTactics,
  markAim,
  markSalvo,
} from './battleship-target-grid';

export type BattleshipBoardProps = GameBoardProps & {
  readonly seats?: readonly GameFrameSeat[] | undefined;
};

function BattleshipPreviewWaters(props: {
  readonly battle: Pick<GameBoardProps, 'position' | 'orientation' | 'testId'>;
}): JSX.Element {
  const aids = useBoardAids();
  const state = createMemo(() => playBattle(props.battle.position));
  const attacker = () =>
    otherSide(requireTwoPlayerSide(props.battle.orientation));
  const shots = createMemo(() => state().shots[attacker()]);
  const cells = createMemo(() =>
    shotGridCells({
      shots: shots(),
      mode: state().mode,
      drop: state().drops?.[attacker()],
      interactive: false,
      aiming: null,
    })
  );
  const sunk = createMemo(() => sunkTargetShipOverlays(shots()));
  return (
    <Waters
      activity="review"
      vessels={sunk()}
      cells={cells()}
      preferences={aids()}
      testId={props.battle.testId}
      label={t`${sideName(props.battle.orientation)} waters`}
    />
  );
}

/** Compare the viewer's own waters and private fleet with public shots at the rival. Spectators see public shots for both sides. */
export function BattleshipBoard(props: BattleshipBoardProps): JSX.Element {
  return (
    <FleetPosition publicRecord={<BattleshipPreviewWaters battle={props} />}>
      <ActivePosition battle={props} />
    </FleetPosition>
  );
}
function ActivePosition(props: { battle: BattleshipBoardProps }): JSX.Element {
  return playBoard(untrack(() => props.battle));
}
function playBattle(position: GameBoardProps['position']) {
  return (
    readBattleshipPosition(position) ??
    decodeBattleshipPosition(BATTLESHIP_PREFIX)
  );
}

type PlayBattle = ReturnType<typeof playBattle>;

export const LOCK_ON_MS = 900;

const LOCK_ON_TICK_MS = 50;

function createLockCountdown(deadline: () => number | null) {
  return createTimedValue(
    (now) => {
      const until = deadline();
      return until === null
        ? 0
        : Math.min(1, Math.max(0, (until - now) / LOCK_ON_MS));
    },
    (left, now) => (left > 0 ? now + LOCK_ON_TICK_MS : null)
  );
}
function createLockState(props: GameBoardProps) {
  const position = createMemo(() => props.position);
  const syncKey = createMemo(() => props.syncKey);
  return createSignal<{
    readonly cell: string;
    readonly deadline: number;
  } | null>(() => {
    position();
    syncKey();
    return null;
  });
}
function createCountdownTimer(timers: ReturnType<typeof useTimers>) {
  let handle: unknown = null;
  const stop = (): void => {
    if (handle !== null) timers.clearTimeout(handle);
    handle = null;
  };
  onCleanup(stop);
  return {
    stop,
    start: (delayMs: number, onFire: () => void): void => {
      stop();
      handle = timers.setTimeout(() => {
        handle = null;
        onFire();
      }, delayMs);
    },
  };
}

function createLockOn(
  props: GameBoardProps,
  canFire: () => boolean,
  fire: (cell: string) => void
) {
  const cues = useGameCuePort();
  const clock = useClock();
  const timer = createCountdownTimer(useTimers());
  const [lock, setLock] = createLockState(props);
  const locked = (): string | null => lock()?.cell ?? null;
  const remaining = createLockCountdown(() => lock()?.deadline ?? null);
  const release = (): void => {
    timer.stop();
    setLock(null);
  };
  createEffect(
    () => `${props.position}\0${props.syncKey}`,
    (value, previous) => {
      if (previous !== undefined && value !== previous) timer.stop();
    }
  );
  createEffect(canFire, (live) => {
    if (!live) release();
  });
  const lockOn = (cell: string): void => {
    setLock({ cell, deadline: clock.now() + LOCK_ON_MS });
    cues.play('sonar-ping');
    timer.start(LOCK_ON_MS, () =>
      untrack(() => {
        if (locked() === cell && canFire()) {
          setLock(null);
          fire(cell);
        }
      })
    );
  };
  const toggle = (cell: string): void => {
    if (!canFire()) return;
    if (locked() === cell) {
      cues.feel?.('deselect');
      release();
    } else lockOn(cell);
  };
  return {
    locked,
    remaining,
    release,
    lockOn: (cell: string): void => {
      if (canFire()) lockOn(cell);
    },
    toggle,
  };
}

function targetingKey(props: GameBoardProps, interactive: boolean) {
  return [props.position, props.syncKey, props.orientation, interactive];
}

function createPlayTargeting(
  props: GameBoardProps,
  battle: () => PlayBattle,
  interactive: () => boolean
) {
  const { round, powers, setSelected } = createRoundSelection(props, battle);
  const tactics = createTactics(props, battle, interactive, powers);
  const salvo = createSalvoStaging(
    props,
    battle,
    () => interactive() && !tactics.armed()
  );
  const aim = createAim(props, round);
  const lock = createLockOn(
    props,
    () => interactive() && !salvo.active() && aim.aiming() === null,
    aim.fire
  );
  const queue = createShotQueue(props, battle, interactive, lock.lockOn);
  const patterns = createRoundAim({
    enabled: () =>
      hasPowers(battle().mode) && !salvo.active() && !tactics.armed(),
    powers,
    sync: () => targetingKey(props, interactive()),
    reset: () => {
      lock.release();
      queue.clear();
    },
    start: (cell, next) => {
      setSelected(tactics.armed() ?? next);
      if (queue.queueable()) queue.toggle(cell);
      else lock.toggle(cell);
    },
  });
  return {
    aim,
    controls: () =>
      tactics.controls(
        patterns.cancel,
        salvo.clear,
        aim.aiming() !== null || salvo.firing()
      ),
    round,
    salvo,
    patterns,
    locked: lock.locked,
    remaining: lock.remaining,
    queueable: queue.queueable,
    queued: queue.queued,
    aimAt: (cell: string): void => {
      if (salvo.active()) {
        salvo.toggle(cell);
        return;
      }
      if (lock.locked() === cell || queue.queued() === cell) patterns.cancel();
      else patterns.aim(cell);
    },
  };
}

type PlayTargeting = ReturnType<typeof createPlayTargeting>;

function createOwnGrids(
  fleet: () => ReturnType<typeof parseFleet> | null,
  side: () => 'white' | 'black',
  animate: () => boolean,
  battle: () => PlayBattle
) {
  const rival = () => otherSide(side());
  const incoming = () => battle().shots[rival()];
  const ownDrop = () => battle().drops?.[rival()];
  const own = useShotHistory(() => {
    const mine = fleet();
    return mine === null
      ? shotGridCells({
          mode: battle().mode,
          drop: ownDrop(),
          shots: incoming(),
          interactive: false,
          aiming: null,
        })
      : fleetGridCells(mine, incoming(), battle().mode, ownDrop());
  }, animate);
  const ownShips = createMemo(() => {
    const mine = fleet();
    return mine === null
      ? sunkTargetShipOverlays(incoming())
      : ownShipOverlays(mine, incoming());
  });
  const ownRoster = createMemo<readonly FleetRosterShip[]>(() => {
    const mine = fleet();
    return mine === null
      ? enemyFleetRoster(incoming(), battle().mode)
      : ownFleetRoster(mine, incoming());
  });
  return { own, ownShips, ownRoster };
}

function decorateAim(
  targeting: PlayTargeting,
  guide: ReturnType<typeof useDensityGuide>,
  cells: ReturnType<typeof shotGridCells>,
  mode?: string
) {
  const base = targeting.patterns.decorate(
    markAim(
      cells,
      targeting.aim.aiming() === null
        ? (targeting.locked() ?? targeting.queued())
        : null,
      targeting.round(),
      mode
    ),
    mode
  );
  return guide.decorate(
    targeting.salvo.active()
      ? markSalvo(base, targeting.salvo.staged(), targeting.salvo.needed())
      : base
  );
}
function isLiveOpponentTurn(
  props: GameBoardProps,
  battle: PlayBattle,
  interactive: boolean
): boolean {
  return (
    !props.replay &&
    props.setup !== null &&
    !interactive &&
    battle.winner === null &&
    battle.turn !== requireTwoPlayerSide(props.orientation)
  );
}
function createTargetGrids(
  props: BattleshipBoardProps,
  interactive: () => boolean,
  targeting: PlayTargeting,
  review: ReturnType<typeof useBattleReview>
) {
  const battle = review.position;
  const side = () => requireTwoPlayerSide(props.orientation);
  const rival = () => otherSide(side());
  const outgoing = () => battle().shots[side()];
  const playback = shotAnimation.use();
  const enemy = createMemo(() => review.fleets()?.[rival()]);
  const targetShips = createMemo(() => {
    const ships = enemy();
    return ships
      ? ownShipOverlays(ships, outgoing())
      : sunkTargetShipOverlays(outgoing());
  });
  const targetRoster = createMemo(() =>
    enemyFleetRoster(outgoing(), battle().mode)
  );
  const guide = useDensityGuide(
    battle,
    () => interactive() || isLiveOpponentTurn(props, battle(), interactive()),
    side
  );
  const targetCells = createMemo(() =>
    shotGridCells({
      shots: outgoing(),
      mode: battle().mode,
      drop: battle().drops?.[side()],
      cleared: clearedHaloForShots(outgoing(), battle().mode),
      interactive:
        (interactive() || targeting.queueable()) &&
        targeting.aim.aiming() === null,
      aiming: targeting.aim.aiming(),
      queueing: targeting.queueable(),
    })
  );
  const aimCells = useShotHistory(() => {
    const ships = enemy();
    return ships
      ? reviewFleetCells(ships, outgoing(), battle().mode)
      : decorateAim(targeting, guide, targetCells(), battle().mode);
  }, playback);
  return { playback, targetShips, targetRoster, aimCells, guide };
}
function createPlayGrids(
  props: BattleshipBoardProps,
  interactive: () => boolean,
  targeting: PlayTargeting,
  review: ReturnType<typeof useBattleReview>
) {
  const battle = review.position;
  const side = () => requireTwoPlayerSide(props.orientation);
  const fleet = createMemo(() =>
    props.setup === null
      ? (review.fleets()?.[side()] ?? null)
      : parseFleet(props.setup, boardFor(battle().mode))
  );
  const viewer = () => (props.setup === null ? null : props.orientation);
  const labels = createMemo(() =>
    panelLabels(viewer(), props.orientation, props.seats)
  );
  const target = createTargetGrids(props, interactive, targeting, review);
  return {
    ...createOwnGrids(fleet, side, target.playback, battle),
    labels,
    ...target,
  };
}

function createBattlePresentation(
  props: BattleshipBoardProps,
  battle: () => PlayBattle
) {
  const seated = createMemo<boolean>(
    (was) => was === true || props.setup !== null || props.interactive
  );
  useGameAmbience(() =>
    props.sound !== false && battle().winner === null
      ? 'battleship-ocean'
      : null
  );
  return { seated, preferences: useBoardAids() };
}

function playBoard(props: BattleshipBoardProps): JSX.Element {
  const battle = createMemo(() => playBattle(props.position));
  const interactive = () => props.interactive && battle().winner === null;
  const liveOpponentTurn = () =>
    isLiveOpponentTurn(props, battle(), interactive());
  const targeting = createPlayTargeting(props, battle, interactive);
  const review = useBattleReview(battle);
  const grids = createPlayGrids(props, interactive, targeting, review);
  const { seated, preferences } = createBattlePresentation(props, battle);
  return (
    <FleetEncounter
      review={
        <Show
          when={
            !interactive() && !liveOpponentTurn() && battle().actions.length > 0
          }
        >
          {review.controls()}
          <ShotReview battle={battle()} testId={props.testId} />
        </Show>
      }
      density={grids.guide.controls}
      guide={targeting.controls()}
      preferences={preferences()}
      interactive={interactive()}
      won={battle().winner === props.orientation}
      anchor={targeting.patterns.anchor()}
      patterns={targeting.patterns.choices()}
      salvo={targeting.salvo.state()}
      locked={targeting.locked()}
      remaining={targeting.remaining()}
      firing={targeting.aim.aiming()}
      queueing={targeting.queueable()}
      queued={targeting.queued()}
      testId={props.testId}
      labels={grids.labels()}
      own={grids.own()}
      ownShips={grids.ownShips()}
      ownRoster={grids.ownRoster()}
      target={grids.aimCells()}
      targetShips={grids.targetShips()}
      targetRoster={grids.targetRoster()}
      activeTarget={
        targeting.aim.aiming() ?? targeting.locked() ?? targeting.queued()
      }
      cancelAim={targeting.patterns.cancel}
      onAim={targeting.aimAt}
      ships={props.setup !== null}
      seated={seated()}
      finished={battle().winner !== null}
    />
  );
}
