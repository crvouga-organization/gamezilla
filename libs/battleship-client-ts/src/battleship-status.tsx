import {
  type BattleshipPosition,
  type BattleshipSide,
  decodeBattleshipPosition,
  encodeBattleshipPosition,
  type Shot,
  strongestShot,
} from '@libs/battleship-shared-ts/battleship-position';
import { revealedFleets } from '@libs/battleship-shared-ts/battleship-reveal';
import {
  type Launch,
  lastRound,
  shotBreakdown,
  shotStats,
  shotsThrough,
  shotTimeline,
} from '@libs/battleship-shared-ts/battleship-review';
import { t } from '@lingui/core/macro';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import { assessTargets } from './battleship-companion';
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

function recapStats(side: BattleshipSide, shots: readonly Shot[]) {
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
  const report = assessTargets(before, [entry.shot.cell]);
  const at = entry.shot.cell.toUpperCase();
  return t`${at} · Relative density ${report.accuracy}% of peak. ${report.message}`;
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
  return () => (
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
        run={() => {
          setShow(!show());
        }}
      />
      <Show when={show()}>
        <Narrative purpose="guidance" update="event" liveValue>
          {reviewHint(battle(), events()[cursor() - 1])}
        </Narrative>
      </Show>
    </>
  );
}
function reviewStats(position: () => BattleshipPosition) {
  return (
    <>
      {' '}
      <Narrative purpose="guidance" update="event">
        {recapStats('white', position().shots.white)}
      </Narrative>
      <Narrative purpose="guidance" update="event">
        {recapStats('black', position().shots.black)}
      </Narrative>
    </>
  );
}
export function useBattleReview(battle: () => BattleshipPosition) {
  const events = createMemo(() =>
    battle().winner ? shotTimeline(battle()) : []
  );
  const [cursor, setCursor] = createSignal(() => events().length);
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
        run={() => {
          setCursor(1);
        }}
      />
      <Action
        purpose="alternative"
        label={t`Previous shot`}
        disabled={cursor() === 0}
        run={() => {
          setCursor(Math.max(0, cursor() - 1));
        }}
      />
      <Action
        purpose="alternative"
        label={t`Next shot`}
        disabled={cursor() === events().length}
        run={() => {
          setCursor(Math.min(events().length, cursor() + 1));
        }}
      />
      <Action
        purpose="alternative"
        label={t`Final position`}
        disabled={cursor() === events().length}
        run={reset}
      />
      {tools()}
      <Narrative purpose="guidance" update="event" liveValue>
        {launchText(events(), cursor())}
      </Narrative>
      {reviewStats(position)}
    </>
  );
  const controls = () => (
    <Show when={battle().winner}>
      <ReplayControls reset={reset} steps={steps} />
    </Show>
  );
  const fleets = createMemo(() => revealedFleets(battle()));
  return { position, controls, fleets };
}

function ReplayControls(props: {
  reset: () => void;
  steps: () => JSX.Element;
}) {
  const [open, setOpen] = createSignal(false);
  return (
    <>
      <Action
        purpose="alternative"
        label={open() ? t`Close replay` : t`Replay moves`}
        expanded={open()}
        run={() => {
          if (open()) props.reset();
          setOpen(!open());
        }}
      />
      <Show when={open()}>{props.steps()}</Show>
    </>
  );
}
