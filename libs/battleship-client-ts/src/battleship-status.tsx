import {
  type BattleshipPosition,
  type BattleshipSide,
  decodeBattleshipPosition,
  encodeBattleshipPosition,
  parseRound,
  type Shot,
  strongestShot,
} from '@libs/battleship-shared-ts/battleship-position';
import { revealedFleets } from '@libs/battleship-shared-ts/battleship-reveal';
import {
  type Launch,
  shotStats,
  shotsThrough,
  shotTimeline,
} from '@libs/battleship-shared-ts/battleship-timeline';
import { t } from '@lingui/core/macro';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { createMemo, createSignal, Show } from 'solid-js';
import { assessTargets } from './battleship-companion';
import {
  shipName,
  shotSentence,
  sideName,
  turnSentence,
} from './battleship-copy';

function shotOutcome(shot: Shot): string {
  const cell = shot.cell.toUpperCase();
  if (shot.outcome === 'miss') return t`Missed at ${cell}.`;
  if (shot.outcome === 'hit' || shot.ship === undefined)
    return t`Hit at ${cell}.`;
  return t`${shipName(shot.ship)} sunk.`;
}
function ownTurn(): string {
  return t`Your turn.`;
}
function otherTurn(
  turn: GameSide,
  nameOf: (side: GameSide) => string | null
): string {
  const name = nameOf(turn);
  if (name !== null) return t`${name} to fire.`;
  return turn === 'white' ? t`Blue to fire.` : t`Red to fire.`;
}

export function statusText(
  battle: BattleshipPosition,
  viewer: GameSide | null,
  nameOf: (side: GameSide) => string | null = () => null
): string {
  const { turn, winner } = battle;
  const named = (side: GameSide): string => nameOf(side) ?? sideName(side);
  const action = battle.actions.at(-1);
  const shot = action === undefined ? null : strongestShot(action);
  if (shot === null)
    return turnSentence({ turn, winner, viewer, nameOf: named });
  if (winner === null) {
    return ongoingStatus(battle, viewer, shot, nameOf);
  }
  const shooter: GameSide =
    battle.lastMover ?? (battle.actions.length % 2 === 1 ? 'white' : 'black');
  const fired = shotSentence(shot, shooter === viewer ? null : named(shooter));
  return `${fired} ${turnSentence({ turn, winner, viewer, nameOf: named })}`;
}

function ongoingStatus(
  battle: BattleshipPosition,
  viewer: GameSide | null,
  shot: Shot,
  nameOf: (side: GameSide) => string | null
): string {
  const { turn } = battle;
  const action = battle.actions.at(-1);
  const next =
    viewer === turn
      ? battle.lastMover === turn
        ? t`Go again.`
        : ownTurn()
      : otherTurn(turn, nameOf);
  const round = action ? parseRound(action) : null;
  if (round && round.round !== 'single') {
    const hits = round.shots.filter((s) => s.outcome !== 'miss').length;
    const total = round.shots.length;
    const sunk = round.shots.filter((s) => s.outcome === 'sunk').length;
    return sunk
      ? t`${hits}/${total} hits · ${sunk} sunk. ${next}`
      : t`${hits}/${total} hits. ${next}`;
  }
  return `${shotOutcome(shot)} ${next}`;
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
  const controls = () => (
    <Show when={battle().winner}>
      {reviewStats(position)}
      <Narrative purpose="guidance" update="event" liveValue>
        {launchText(events(), cursor())}
      </Narrative>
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
        run={() => {
          setCursor(events().length);
        }}
      />
      {tools()}
    </Show>
  );
  const fleets = createMemo(() => revealedFleets(battle()));
  return { position, controls, fleets };
}
