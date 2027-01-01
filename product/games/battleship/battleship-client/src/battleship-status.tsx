import { t } from '@lingui/core/macro';
import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { useClock, useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { BoardView } from '@product/battleship-board-client/encounter';
import {
  type BattleshipPosition,
  type BattleshipSide,
  decodeBattleshipPosition,
  encodeBattleshipPosition,
  type Shot,
} from '@product/battleship-shared/battleship-position';
import { revealedFleets } from '@product/battleship-shared/battleship-reveal';
import {
  type Launch,
  lastRound,
  shotBreakdown,
  shotStats,
  shotsThrough,
  shotTimeline,
} from '@product/battleship-shared/battleship-review';
import { strongestShot } from '@product/battleship-shared/shot-codec';
import { createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js';
import { assessShot } from './battleship-companion';
import {
  powerName,
  shotSentence,
  sideName,
  turnSentence,
} from './battleship-copy';

function ownTurn(again: boolean): string {
  return again ? t`Go again.` : t`Your turn.`;
}
function otherTurn(
  turn: GameSide,
  nameOf: (side: GameSide) => string | null
): string {
  const name = nameOf(turn);
  if (name !== null) return t`${name} to fire.`;
  return turn === 'white' ? t`Blue to fire.` : t`Red to fire.`;
}

function pickupSuffix(
  earned: Parameters<typeof powerName>[0] | undefined,
  actor: string | null
): string {
  if (earned === undefined) return '';
  const name = powerName(earned);
  return actor === null
    ? ` ${t`Collected ${name}!`}`
    : ` ${t`${actor} collected ${name}.`}`;
}

function roundStatus(
  shots: readonly Shot[],
  actor: string | null,
  collected: string,
  next: string
): string {
  const { hits, total, sunk } = shotBreakdown(shots);
  const result =
    actor === null
      ? t`You hit ${hits}/${total}`
      : t`${actor} hit ${hits}/${total}`;
  return sunk.length
    ? `${t`${result} · ${sunk.length} sunk.`}${collected} ${next}`
    : `${t`${result}.`}${collected} ${next}`;
}

export function statusText(
  battle: BattleshipPosition,
  viewer: GameSide | null,
  nameOf: (side: GameSide) => string | null = () => null
): string {
  const { turn, winner } = battle;
  const named = (side: GameSide): string => nameOf(side) ?? sideName(side);
  const round = lastRound(battle);
  const shot = round && strongestShot(round.shots);
  if (!round || !shot)
    return turnSentence({ turn, winner, viewer, nameOf: named });

  const actor = round.shooter === viewer ? null : named(round.shooter);
  const fired = shotSentence(shot, actor);
  if (winner !== null)
    return `${fired} ${turnSentence({ turn, winner, viewer, nameOf: named })}`;
  const next =
    viewer === turn ? ownTurn(round.shooter === turn) : otherTurn(turn, nameOf);
  const collected = pickupSuffix(round.earned, actor);
  if (round.round !== 'single')
    return roundStatus(round.shots, actor, collected, next);
  return `${fired}${collected} ${next}`;
}

function fleetRates({ shots }: BattleshipPosition) {
  const rate = (fired: readonly Shot[]) => {
    const hitRate = shotBreakdown(fired).hitRate;
    return hitRate === null ? t`no shots` : t`${hitRate}%`;
  };
  return t`Hit rate · Blue ${rate(shots.white)} · Red ${rate(shots.black)}`;
}

function recapStats(side: BattleshipSide, shots: readonly Shot[]) {
  if (!shots.length) return t`${sideName(side)} · No shots fired`;
  const { accuracy, hits, misses, sunk, shotsPerSink } = shotStats(shots);
  const name = sideName(side);
  const count = shots.length;
  const stats = t`${name} · ${accuracy}% accuracy · Shots ${count} · Hits ${hits} · Misses ${misses} · Sunk ${sunk}`;
  return shotsPerSink === null
    ? stats
    : t`${stats} · ${shotsPerSink} shots per sinking`;
}
function launchText(events: readonly Launch[], cursor: number) {
  const entry = events[cursor - 1];
  if (!entry) return t`Before the first shot`;
  const count = events.length;
  const result = shotSentence(entry.shot, sideName(entry.side));
  if (entry.shot.contacts !== undefined)
    return t`Shot ${cursor} of ${count} · ${result} Radar · Occupied cells ${entry.shot.contacts}`;
  return t`Shot ${cursor} of ${count} · ${result}`;
}

function reviewHint(battle: BattleshipPosition, entry: Launch | undefined) {
  if (!entry) return t`Look for long open lanes before the first shot.`;
  const before = decodeBattleshipPosition(
    encodeBattleshipPosition(
      battle.actions.slice(0, entry.roundIndex),
      battle.mode
    )
  );
  const action = battle.actions[entry.roundIndex] ?? '';
  const report = assessShot(before, entry.shot.cell, action);
  const at = entry.shot.cell.toUpperCase();
  return t`${report.message} ${at} · Relative density ${report.accuracy}% of peak.`;
}
function createReviewTools(
  battle: () => BattleshipPosition,
  events: () => readonly Launch[],
  cursor: () => number,
  jump: (n: number) => void
) {
  const [show, setShow] = createSignal(false);
  const sinking = createMemo(() =>
    events().findIndex(
      (event, i) => i >= cursor() && event.shot.outcome === 'sunk'
    )
  );
  return (position: () => BattleshipPosition) => (
    <>
      <Action
        purpose="alternative"
        label={t`Next sinking`}
        disabled={sinking() < 0}
        run={() => jump(sinking() + 1)}
      />
      <Action
        purpose="alternative"
        label={show() ? t`Hide analysis` : t`Analyze shot`}
        dataSet={{ action: 'analyze-shot' }}
        expanded={show()}
        run={() => setShow(!show())}
      />
      <Narrative purpose="setup" update="event" liveValue>
        {launchText(events(), cursor())}
      </Narrative>
      <Show
        when={show()}
        fallback={
          <Narrative purpose="setup" update="event">
            {fleetRates(position())}
          </Narrative>
        }
      >
        <Narrative purpose="setup" update="event" liveValue>
          {reviewHint(battle(), events()[cursor() - 1])}
        </Narrative>
        {reviewStats(position)}
      </Show>
    </>
  );
}
function reviewStats(position: () => BattleshipPosition) {
  return (
    <>
      <Narrative purpose="setup" update="event">
        {recapStats('white', position().shots.white)}
      </Narrative>
      <Narrative purpose="setup" update="event">
        {recapStats('black', position().shots.black)}
      </Narrative>
    </>
  );
}
export function useBattleReview(battle: () => BattleshipPosition) {
  const events = createMemo(() =>
    battle().winner ? shotTimeline(battle()) : []
  );
  const [cursor, setCursor] = createSteadySignal(() => events().length);
  const position = createMemo(() => {
    const end = battle();
    return !end.winner || cursor() === events().length
      ? end
      : { ...end, shots: shotsThrough(events(), cursor()) };
  });
  const tools = createReviewTools(battle, events, cursor, setCursor);
  const reset = () => setCursor(events().length);
  const steps = () => (
    <>
      <Action
        purpose="alternative"
        label={t`First shot`}
        disabled={cursor() <= 1}
        run={() => setCursor(1)}
      />
      <Action
        purpose="alternative"
        label={t`Previous shot`}
        disabled={cursor() === 0}
        run={() => setCursor(Math.max(0, cursor() - 1))}
      />
      <Action
        purpose="alternative"
        label={t`Next shot`}
        disabled={cursor() === events().length}
        run={() => setCursor(Math.min(events().length, cursor() + 1))}
      />
      <Action
        purpose="alternative"
        label={t`Final position`}
        disabled={cursor() === events().length}
        run={reset}
      />
      {tools(position)}
    </>
  );
  const controls = () => <Show when={battle().winner}>{steps()}</Show>;
  const fleets = createMemo(() => revealedFleets(battle()));
  const through = () =>
    cursor() === events().length ? null : events().slice(0, cursor());
  return { position, controls, fleets, through };
}

export const LOCK_ON_MS = 900;
export const TURN_TRANSITION_MS = 1200;

const LOCK_ON_TICK_MS = 50;

type TurnPause = 'to-own' | 'to-target' | null;

export type TurnFocusSource = {
  readonly outgoing: () => number;
  readonly incoming: () => number;
  readonly interactive: () => boolean;
  readonly rivalTurn: () => boolean;
  readonly won: () => boolean;
  readonly finished: () => boolean;
  readonly seatedLive: () => boolean;
};

type TurnSnapshot = {
  readonly outgoing: number;
  readonly incoming: number;
  readonly interactive: boolean;
  readonly won: boolean;
  readonly finished: boolean;
  readonly seatedLive: boolean;
};

type FocusActions = {
  readonly cancelPause: () => void;
  readonly setView: (next: BoardView) => void;
  readonly scheduleToOwn: () => void;
  readonly scheduleToTarget: () => void;
  readonly view: () => BoardView;
  readonly pause: () => TurnPause;
  readonly rivalTurn: () => boolean;
};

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

function reconcileFinished(
  curr: TurnSnapshot,
  prev: TurnSnapshot,
  actions: FocusActions
): void {
  actions.cancelPause();
  if (curr.won) actions.setView('target');
  else if (curr.seatedLive && !prev.finished && curr.incoming > prev.incoming)
    actions.setView('own');
}

function outgoingEndedTurn(
  curr: TurnSnapshot,
  prev: TurnSnapshot,
  rivalTurn: () => boolean
): boolean {
  if (curr.outgoing <= prev.outgoing) return false;
  if (!curr.interactive) return rivalTurn();
  return curr.incoming > prev.incoming;
}

function reconcileIncomingTurn(actions: FocusActions): void {
  if (actions.pause() === 'to-own') return;
  if (actions.view() === 'own') actions.scheduleToTarget();
  else actions.cancelPause();
}

function reconcileLiveTurn(
  curr: TurnSnapshot,
  prev: TurnSnapshot,
  actions: FocusActions
): void {
  if (curr.outgoing < prev.outgoing || curr.incoming < prev.incoming) {
    actions.cancelPause();
    actions.setView(curr.interactive ? 'target' : 'own');
    return;
  }
  if (outgoingEndedTurn(curr, prev, actions.rivalTurn)) {
    if (actions.view() === 'target') actions.scheduleToOwn();
    else actions.cancelPause();
    return;
  }
  if (curr.incoming > prev.incoming && curr.interactive) {
    reconcileIncomingTurn(actions);
    return;
  }
  if (curr.interactive && !prev.interactive) {
    actions.cancelPause();
    actions.setView('target');
  }
}

function reconcileTurnFocus(
  curr: TurnSnapshot,
  prev: TurnSnapshot,
  actions: FocusActions
): void {
  if (curr.finished) {
    reconcileFinished(curr, prev, actions);
    return;
  }
  if (!curr.seatedLive) {
    actions.cancelPause();
    if (curr.interactive || curr.won) actions.setView('target');
    return;
  }
  reconcileLiveTurn(curr, prev, actions);
}

function readSnapshot(source: TurnFocusSource): TurnSnapshot {
  return {
    outgoing: source.outgoing(),
    incoming: source.incoming(),
    interactive: source.interactive(),
    won: source.won(),
    finished: source.finished(),
    seatedLive: source.seatedLive(),
  };
}

function createFocusScheduler(
  source: TurnFocusSource,
  setViewRaw: (next: BoardView) => void
) {
  const [pause, setPause] = createSignal<TurnPause>(null);
  const timer = createCountdownTimer(useTimers());
  const cancelPause = (): void => {
    timer.stop();
    setPause(null);
  };
  const scheduleToTarget = (): void => {
    setPause('to-target');
    timer.start(TURN_TRANSITION_MS, () =>
      untrack(() => {
        setPause(null);
        setViewRaw('target');
      })
    );
  };
  const scheduleToOwn = (): void => {
    setPause('to-own');
    timer.start(TURN_TRANSITION_MS, () =>
      untrack(() => {
        setViewRaw('own');
        if (source.interactive() && !source.finished()) scheduleToTarget();
        else setPause(null);
      })
    );
  };
  return { pause, cancelPause, scheduleToOwn, scheduleToTarget };
}

export function createTurnFocus(source: TurnFocusSource) {
  const [view, setViewRaw] = createSignal<BoardView>(
    untrack(() => (source.interactive() || source.won() ? 'target' : 'own'))
  );
  const scheduler = createFocusScheduler(source, setViewRaw);
  const selectView = (next: BoardView): void => {
    scheduler.cancelPause();
    setViewRaw(next);
  };
  const holdTarget = (): void => {
    if (scheduler.pause() === 'to-own') scheduler.cancelPause();
  };
  const actions: FocusActions = {
    cancelPause: scheduler.cancelPause,
    setView: setViewRaw,
    scheduleToOwn: scheduler.scheduleToOwn,
    scheduleToTarget: scheduler.scheduleToTarget,
    view,
    pause: scheduler.pause,
    rivalTurn: source.rivalTurn,
  };
  createSteadyEffect(
    () => readSnapshot(source),
    (curr, prev) =>
      untrack(() => {
        if (prev !== undefined) reconcileTurnFocus(curr, prev, actions);
      })
  );
  return { view, pause: scheduler.pause, selectView, holdTarget };
}

function createLockCountdown(deadline: () => number | null) {
  return createDisplayTimedValue(
    (now) => {
      const until = deadline();
      return until === null
        ? 0
        : Math.min(1, Math.max(0, (until - now) / LOCK_ON_MS));
    },
    (left, now) => (left > 0 ? now + LOCK_ON_TICK_MS : null)
  );
}

type TargetLockOnOptions = {
  readonly syncKey: () => string;
  readonly canFire: () => boolean;
  readonly fire: (cell: string) => void;
  readonly onLock: () => void;
  readonly onDeselect: () => void;
};

type LockEntry = {
  readonly cell: string;
  readonly deadline: number;
};

export function createTargetLockOn(options: TargetLockOnOptions) {
  const clock = useClock();
  const timer = createCountdownTimer(useTimers());
  const sync = createMemo(options.syncKey);
  let lockedAtSync: string | null = null;
  const [lock, setLock] = createSteadySignal(
    sync,
    (): LockEntry | null => null
  );
  const locked = (): string | null => lock()?.cell ?? null;
  const remaining = createLockCountdown(() => lock()?.deadline ?? null);
  const release = (): void => {
    timer.stop();
    lockedAtSync = null;
    setLock(null);
  };
  createSteadyEffect(sync, (value, previous) => {
    if (previous !== undefined && value !== previous && lockedAtSync !== value)
      timer.stop();
  });
  createSteadyEffect(options.canFire, (live) => {
    if (!live) release();
  });
  const lockOn = (cell: string): void => {
    lockedAtSync = untrack(sync);
    setLock({ cell, deadline: clock.now() + LOCK_ON_MS });
    options.onLock();
    timer.start(LOCK_ON_MS, () =>
      untrack(() => {
        if (locked() === cell && options.canFire()) {
          lockedAtSync = null;
          setLock(null);
          options.fire(cell);
        }
      })
    );
  };
  const toggle = (cell: string): void => {
    if (!options.canFire()) return;
    if (locked() === cell) {
      options.onDeselect();
      release();
    } else lockOn(cell);
  };
  return {
    locked,
    remaining,
    release,
    lockOn: (cell: string): void => {
      if (options.canFire()) lockOn(cell);
    },
    toggle,
  };
}
