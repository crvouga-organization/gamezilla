import type { RoomState } from '@platform/room-shared/types';
import type { RaceView } from '@product/game-session-harness/live-network-system';
import type { RaceState } from '@product/game-session-harness/network-race';
import { decode } from '@product/game-session-harness/network-race';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import type { SimulationInputPayload } from '@product/game-simulation-shared/simulation-messages';

export const RACE_PLAYERS = { white: 'alice', black: 'bob' } as const;
export type RaceSide = keyof typeof RACE_PLAYERS;
export const RACE_SIDES: readonly RaceSide[] = ['white', 'black'];
const RACE_LENGTH = 10_000;
const AWAY_LIMIT_MS = 30_000;

export type RaceRule =
  | 'only-chosen-inputs'
  | 'inputs-count-once'
  | 'confirmed-is-kept'
  | 'never-backwards'
  | 'finished-stays'
  | 'result-is-earned'
  | 'moments-sent-once'
  | 'one-answer-each';

type ConfirmedRace = { readonly tick: number; readonly state: string };
type Report = (rule: RaceRule, evidence: string) => void;
type Steering = {
  readonly chosen: Readonly<Record<RaceSide, Set<string>>>;
  readonly sent: Readonly<Record<RaceSide, SimulationInputPayload[]>>;
};

type ConfirmedRecord = {
  readonly confirmed: (viewer: string, race: ConfirmedRace) => void;
  readonly furthest: () => RaceState | null;
  readonly retained: (tick: number, position: string) => boolean;
  readonly counted: (
    side: RaceSide,
    race: RaceState
  ) => readonly SimulationInputPayload[];
};
type ScreenRecord = {
  readonly shown: (
    viewer: string,
    epoch: string | undefined,
    view: RaceView
  ) => void;
  readonly left: (viewer: string) => void;
  readonly isRacing: (viewer: string) => boolean;
  readonly earlierEpochs: (viewer: string) => readonly string[];
};
type TrafficRecord = {
  readonly asked: (viewer: string) => void;
  readonly sent: (moment: string, only: readonly string[] | undefined) => void;
};
type ResultRecord = {
  readonly present: (people: readonly string[], at: number) => void;
  readonly committed: (state: RoomState, at: number) => void;
};
export type RaceRecord = ConfirmedRecord &
  ScreenRecord &
  TrafficRecord &
  ResultRecord & {
    readonly choosing: (
      side: RaceSide,
      value: number,
      act: () => boolean
    ) => void;
    readonly latestChoice: (side: RaceSide) => number | null;
    readonly steered: (person: string, input: SimulationInputPayload) => void;
    readonly brokenBy: (rule: RaceRule) => string | null;
  };

function followSent(
  { inputs }: RaceState,
  side: RaceSide,
  { chosen, sent }: Steering
): {
  readonly counted: readonly SimulationInputPayload[];
  readonly unexplained: string | null;
} {
  const counted: SimulationInputPayload[] = [];
  let next = 0;
  for (const input of inputs) {
    const [tick, player, sequence, value = ''] = input.split(':');
    if (player !== side || !chosen[side].has(value)) continue;
    const at = sent[side].findIndex(
      (message, index) =>
        index >= next &&
        message.tick <= Number(tick) &&
        message.sequence === Number(sequence) &&
        String(message.value) === value
    );
    const message = sent[side][at];
    if (message === undefined) return { counted, unexplained: input };
    counted.push(message);
    next = at + 1;
  }
  return { counted, unexplained: null };
}

function repeatedInput(race: RaceState, steering: Steering): string | null {
  const [white, black] = RACE_SIDES.map(
    (side) => followSent(race, side, steering).unexplained
  );
  return white ?? black ?? null;
}

function foreignInput(
  { inputs }: RaceState,
  { chosen }: Steering
): string | null {
  return (
    inputs.find((input) => {
      const [, side, , value = ''] = input.split(':');
      const known = side === 'white' || side === 'black';
      return !known || !chosen[side].has(value);
    }) ?? null
  );
}

type Judged = ConfirmedRace & { readonly race: RaceState };

function continues(earlier: Judged, later: Judged): boolean {
  if (earlier.tick === later.tick) return earlier.state === later.state;
  const untilThen = later.race.inputs.filter(
    (input) => Number(input.split(':')[0]) <= earlier.tick
  );
  return (
    earlier.race.distance < later.race.distance &&
    earlier.race.inputs.join(' ') === untilThen.join(' ')
  );
}

function inOneRace(known: Judged, next: Judged): boolean {
  return next.tick < known.tick
    ? continues(next, known)
    : continues(known, next);
}

function recordConfirmed(report: Report, steering: Steering): ConfirmedRecord {
  const furthest: { race: Judged | null } = { race: null };
  return {
    furthest: () => furthest.race?.race ?? null,
    retained: (tick, state) => {
      const known = furthest.race;
      if (known === null) return true;
      const race = decode(state);
      return (
        race !== null &&
        tick >= known.tick &&
        continues(known, { tick, state, race })
      );
    },
    counted: (side, race) => followSent(race, side, steering).counted,
    confirmed: (viewer, { tick, state }) => {
      const known = furthest.race;
      if (known?.tick === tick && known.state === state) return;
      const race = decode(state);
      if (race === null) {
        report('confirmed-is-kept', `${viewer} was shown ${state}`);
        return;
      }
      const repeated = repeatedInput(race, steering);
      if (repeated !== null) report('inputs-count-once', repeated);
      const foreign = foreignInput(race, steering);
      if (foreign !== null) report('only-chosen-inputs', foreign);
      const next = { tick, state, race };
      if (known === null || tick >= known.tick) furthest.race = next;
      if (known !== null && !inOneRace(known, next))
        report(
          'confirmed-is-kept',
          `${viewer} was shown tick ${String(tick)}: ${state} after tick ${String(known.tick)}: ${known.state}`
        );
    },
  };
}

function recordScreens(report: Report): ScreenRecord {
  const screens = new Map<
    string,
    { readonly epoch: string; readonly distance: number }
  >();
  const epochs = new Map<string, readonly string[]>();
  return {
    left: (viewer) => {
      screens.delete(viewer);
    },
    isRacing: (viewer) => screens.has(viewer),
    earlierEpochs: (viewer) => epochs.get(viewer)?.slice(0, -1) ?? [],
    shown: (viewer, epoch, { position, paused }) => {
      const known = epochs.get(viewer) ?? [];
      if (epoch !== undefined && known.at(-1) !== epoch)
        epochs.set(viewer, [...known, epoch]);
      const race = position === null ? null : decode(position);
      if (race === null || paused || epoch === undefined) {
        screens.delete(viewer);
        return;
      }
      const before = screens.get(viewer);
      if (before?.epoch === epoch && race.distance < before.distance)
        report(
          'never-backwards',
          `${viewer} saw ${String(before.distance)}, then ${String(race.distance)}`
        );
      screens.set(viewer, { epoch, distance: race.distance });
    },
  };
}

function recordTraffic(report: Report): TrafficRecord {
  const moments = new Set<string>();
  const questions = new Map<string, number>();
  return {
    asked: (viewer) => {
      questions.set(viewer, (questions.get(viewer) ?? 0) + 1);
    },
    sent: (moment, only = []) => {
      if (moments.has(moment)) report('moments-sent-once', moment);
      moments.add(moment);
      for (const viewer of only) {
        const open = questions.get(viewer) ?? 0;
        if (open === 0 && only.length === 1)
          report('one-answer-each', `${viewer} got ${moment}`);
        questions.set(viewer, Math.max(0, open - 1));
      }
    },
  };
}

function unearned(
  { outcome, status, fen }: GameSession,
  awayFor: (person: string) => number
): string | null {
  const away = RACE_SIDES.filter(
    (side) => awayFor(RACE_PLAYERS[side]) >= AWAY_LIMIT_MS
  );
  if (status === 'cancelled')
    return away.length === RACE_SIDES.length
      ? null
      : 'the race was called off before both players had been away';
  if (outcome === 'white wins by finish line')
    return (decode(fen)?.distance ?? 0) >= RACE_LENGTH
      ? null
      : 'the race was won before the finish line';
  if (away.length === RACE_SIDES.length)
    return 'the race was won after both players had stayed away';
  const winner = RACE_SIDES.find((side) => !away.includes(side));
  return away.length === 1 &&
    winner !== undefined &&
    outcome === `${winner} wins because the opponent stayed away`
    ? null
    : 'the race was won from somebody who had not been away';
}

function recordResults(report: Report): ResultRecord {
  const awaySince = new Map<string, number>();
  const results = new Map<string, string>();
  const judge = (game: GameSession, at: number): void => {
    const known = results.get(game.id);
    if (known === undefined && game.status === 'active') return;
    const { status, outcome, fen } = game;
    const result = JSON.stringify({ status, outcome, fen });
    if (known !== undefined && known !== result)
      report('finished-stays', `${known}, then ${result}`);
    if (known !== undefined) return;
    results.set(game.id, result);
    const claim = unearned(
      game,
      (person) => at - (awaySince.get(person) ?? at)
    );
    if (claim !== null) report('result-is-earned', claim);
  };
  return {
    present: (people, at) => {
      for (const person of Object.values(RACE_PLAYERS))
        if (people.includes(person)) awaySince.delete(person);
        else if (!awaySince.has(person)) awaySince.set(person, at);
    },
    committed: (state, at) => {
      const { current } = GameSessionsAttr.from(state);
      if (current !== null) judge(current, at);
    },
  };
}

export function createRaceRecord(): RaceRecord {
  const broken = new Map<RaceRule, string>();
  const chosen = { white: new Set<string>(), black: new Set<string>() };
  const sent: Steering['sent'] = { white: [], black: [] };
  const latest = new Map<RaceSide, number>();
  const report: Report = (rule, evidence) => {
    if (!broken.has(rule)) broken.set(rule, evidence);
  };
  return {
    ...recordConfirmed(report, { chosen, sent }),
    ...recordScreens(report),
    ...recordResults(report),
    ...recordTraffic(report),
    choosing: (side, value, act) => {
      const known = chosen[side].has(String(value));
      chosen[side].add(String(value));
      const taken = act();
      if (taken) latest.set(side, value);
      if (!taken && !known) chosen[side].delete(String(value));
    },
    latestChoice: (side) => latest.get(side) ?? null,
    steered: (person, input) => {
      for (const side of RACE_SIDES)
        if (input.playerId === side && RACE_PLAYERS[side] === person)
          sent[side].push(input);
    },
    brokenBy: (rule) => broken.get(rule) ?? null,
  };
}
