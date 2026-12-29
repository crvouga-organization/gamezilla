import { t } from '@lingui/core/macro';
import type { GameFrameSeat } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import {
  type GameSide,
  requireTwoPlayerSide,
} from '@platform/turn-game-shared/game-rules';
import {
  FleetEncounter,
  FleetPosition,
  type FleetRosterShip,
} from '@product/battleship-board-client/encounter';
import {
  useShotHistory,
  Waters,
} from '@product/battleship-board-client/waters';
import { boardFor } from '@product/battleship-shared/battleship-board';
import { parseFleet } from '@product/battleship-shared/battleship-fleet';
import {
  BATTLESHIP_PREFIX,
  decodeBattleshipPosition,
  otherSide,
  readBattleshipPosition,
} from '@product/battleship-shared/battleship-position';
import { hasPowers } from '@product/battleship-shared/battleship-rounds';
import { clearedHaloForShots } from '@product/battleship-shared/position-helpers';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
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
import {
  createTargetLockOn,
  createTurnFocus,
  LOCK_ON_MS,
  TURN_TRANSITION_MS,
  useBattleReview,
} from './battleship-status';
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

export { LOCK_ON_MS, TURN_TRANSITION_MS };

export type BattleshipBoardProps = GameBoardProps & {
  readonly seats?: readonly GameFrameSeat[] | undefined;
  readonly viewer?: GameSide | null | undefined;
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

function createLockOn(
  props: GameBoardProps,
  canFire: () => boolean,
  fire: (cell: string) => void
) {
  const cues = useGameCuePort();
  return createTargetLockOn({
    syncKey: () => `${props.position}\0${props.syncKey}`,
    canFire,
    fire,
    onLock: () => cues.play('sonar-ping'),
    onDeselect: () => cues.feel?.('deselect'),
  });
}

function targetingKey(props: GameBoardProps, interactive: boolean) {
  return [props.position, props.syncKey, props.orientation, interactive];
}

function aimTarget(
  salvo: ReturnType<typeof createSalvoStaging>,
  locked: () => string | null,
  queued: () => string | null,
  patterns: ReturnType<typeof createRoundAim>
) {
  return (cell: string): void => {
    if (salvo.active()) {
      salvo.toggle(cell);
      return;
    }
    if (locked() === cell || queued() === cell) patterns.cancel();
    else patterns.aim(cell);
  };
}

function createPlayTargeting(
  props: GameBoardProps,
  battle: () => PlayBattle,
  interactive: () => boolean,
  onQueue: () => void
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
      if (queue.queueable()) {
        onQueue();
        queue.toggle(cell);
      } else lock.toggle(cell);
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
    aimAt: aimTarget(salvo, lock.locked, queue.queued, patterns),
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
function isLiveSeatedBattle(
  props: BattleshipBoardProps,
  battle: PlayBattle
): boolean {
  const seated = props.setup !== null || (props.viewer ?? null) !== null;
  return !props.replay && seated && battle.winner === null;
}
type TurnState = {
  readonly interactive: () => boolean;
  readonly live: () => boolean;
};

function createTargetGrids(
  props: BattleshipBoardProps,
  turn: TurnState,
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
    () => turn.live() || isLiveSeatedBattle(props, battle()),
    side
  );
  const targetCells = createMemo(() =>
    shotGridCells({
      shots: outgoing(),
      mode: battle().mode,
      drop: battle().drops?.[side()],
      cleared: clearedHaloForShots(outgoing(), battle().mode),
      interactive:
        (turn.interactive() || targeting.queueable()) &&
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
  turn: TurnState,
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
  const viewer = () =>
    props.setup !== null || isLiveSeatedBattle(props, battle())
      ? props.orientation
      : null;
  const labels = createMemo(() =>
    panelLabels(viewer(), props.orientation, props.seats)
  );
  const target = createTargetGrids(props, turn, targeting, review);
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
    (was) =>
      was === true ||
      props.setup !== null ||
      props.interactive ||
      isLiveSeatedBattle(props, battle())
  );
  return { seated, preferences: useBoardAids() };
}

function useBoardTurnFocus(
  props: BattleshipBoardProps,
  battle: () => PlayBattle,
  liveTurn: () => boolean
) {
  const side = () => requireTwoPlayerSide(props.orientation);
  const rival = () => otherSide(side());
  return createTurnFocus({
    outgoing: () => battle().shots[side()].length,
    incoming: () => battle().shots[rival()].length,
    interactive: liveTurn,
    rivalTurn: () => battle().turn === rival(),
    won: () => battle().winner === props.orientation,
    finished: () => battle().winner !== null,
    seatedLive: () =>
      (props.setup !== null && !props.replay) ||
      isLiveSeatedBattle(props, battle()),
  });
}

function playBoard(props: BattleshipBoardProps): JSX.Element {
  const battle = createMemo(() => playBattle(props.position));
  const liveTurn = () => props.interactive && battle().winner === null;
  const focus = useBoardTurnFocus(props, battle, liveTurn);
  const interactive = () => liveTurn() && focus.pause() === null;
  const targeting = createPlayTargeting(
    props,
    battle,
    interactive,
    focus.holdTarget
  );
  const review = useBattleReview(battle);
  const grids = createPlayGrids(
    props,
    { interactive, live: liveTurn },
    targeting,
    review
  );
  return renderEncounter(props, {
    battle,
    liveTurn,
    focus,
    interactive,
    targeting,
    review,
    grids,
  });
}

type PlayBoardState = {
  readonly battle: () => PlayBattle;
  readonly liveTurn: () => boolean;
  readonly focus: ReturnType<typeof useBoardTurnFocus>;
  readonly interactive: () => boolean;
  readonly targeting: PlayTargeting;
  readonly review: ReturnType<typeof useBattleReview>;
  readonly grids: ReturnType<typeof createPlayGrids>;
};

function renderEncounter(
  props: BattleshipBoardProps,
  state: PlayBoardState
): JSX.Element {
  const { battle, liveTurn, focus, interactive, targeting, review, grids } =
    state;
  const { seated, preferences } = createBattlePresentation(props, battle);
  const showReview = () =>
    !liveTurn() &&
    !isLiveSeatedBattle(props, battle()) &&
    battle().actions.length > 0;
  return (
    <FleetEncounter
      review={
        <Show when={showReview()}>
          {review.controls()}
          <ShotReview battle={battle()} testId={props.testId} />
        </Show>
      }
      density={grids.guide.controls}
      guide={targeting.controls()}
      preferences={preferences()}
      interactive={interactive()}
      won={battle().winner === props.orientation}
      view={focus.view()}
      onSelectView={focus.selectView}
      liveFocus={isLiveSeatedBattle(props, battle())}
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
