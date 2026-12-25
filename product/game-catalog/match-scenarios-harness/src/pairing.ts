import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { Account } from './account';
import { sameAccount, winnersOf } from './account';
import type { Choice } from './choices';
import type { Doubt } from './doubts';
import { INVARIANT } from './doubts';
import type { Facts, Rating } from './facts';
import { ratingKey } from './facts';

const NEW_RATING: Rating = { rating: 1500, games: 0 };
const FIRST_RANGE = 50;
const RANGE_PER_SECOND = 10;
const WIDEST_RANGE = 400;
const SECOND_MS = 1_000;

function rangeAfter(waitedMs: number): number {
  const seconds = Math.max(0, waitedMs) / SECOND_MS;
  return Math.min(WIDEST_RANGE, FIRST_RANGE + RANGE_PER_SECOND * seconds);
}

export function ratingIn(
  { ratings }: Facts,
  person: string,
  pool: string
): Rating {
  return ratings.get(ratingKey(person, pool)) ?? NEW_RATING;
}

type Waiting = {
  readonly person: string;
  readonly rating: number;
  readonly sinceMs: number;
};

export function acceptEachOther(
  people: readonly Waiting[],
  nowMs: number
): boolean {
  return people.every(({ rating, sinceMs }) =>
    people.every(
      (other) => Math.abs(other.rating - rating) <= rangeAfter(nowMs - sinceMs)
    )
  );
}

export function pairingDoubts(
  account: Account,
  before: Facts,
  { pool, nowMs }: { readonly pool: string; readonly nowMs: number }
): readonly Doubt[] {
  const waits = account.seats.map((person) => ({
    person,
    search: before.searches.get(person) ?? null,
    rating: ratingIn(before, person, pool).rating,
  }));
  const evidence = { game: account.id, choice: account.choice, waits, nowMs };
  if (waits.some(({ search }) => search?.choice !== account.choice))
    return [
      {
        invariant: INVARIANT.beginnings,
        claim: 'somebody is put into a matched game they were not waiting for',
        evidence,
      },
    ];
  const waiting = waits.map(({ person, rating, search }) => ({
    person,
    rating,
    sinceMs: search?.sinceMs ?? nowMs,
  }));
  return acceptEachOther(waiting, nowMs)
    ? []
    : [
        {
          invariant: INVARIANT.range,
          claim: 'people are paired whose ratings are still too far apart',
          evidence,
        },
      ];
}

export function assignmentDoubts(
  game: Account,
  before: Facts,
  after: Facts
): readonly Doubt[] {
  const people = new Set([
    ...game.seats,
    ...after.projections.keys(),
    ...after.playing.keys(),
  ]);
  const errors = [...people].flatMap((person) => {
    const waiting = before.searches.get(person);
    const result = after.projections.get(person);
    const playing = after.playing.get(person);
    const seated = game.seats.includes(person);
    const correct = seated
      ? waiting !== undefined &&
        result?.standing === 'matched' &&
        result.id === waiting.id &&
        result.choice === game.choice &&
        result.match === game.id &&
        playing === game.id
      : result?.match !== game.id && playing !== game.id;
    return correct ? [] : [{ person, seated, waiting, result, playing }];
  });
  if (errors.length === 0 && new Set(game.seats).size === game.seats.length)
    return [];
  return [
    {
      invariant: INVARIANT.assignment,
      claim: 'the match and the search or player records disagree about a seat',
      evidence: {
        game: game.id,
        choice: game.choice,
        seats: game.seats,
        errors,
      },
    },
  ];
}

function balanceOf(person: string, games: readonly Account[]): number {
  return games
    .filter(
      ({ seats, ending }) =>
        seats.length === 2 && ending !== null && ending.outcome !== 'aborted'
    )
    .reduce((balance, { seats }) => {
      if (seats[0] === person) return balance + 1;
      return seats[1] === person ? balance - 1 : balance;
    }, 0);
}

export function sideDoubts(
  { id, seats }: Account,
  earlier: readonly Account[]
): readonly Doubt[] {
  const [first = 0, second = 0] = seats.map((seat) => balanceOf(seat, earlier));
  return seats.length > 2 || first <= second
    ? []
    : [
        {
          invariant: INVARIANT.sides,
          claim:
            'the first side goes to the person who already had it more often',
          evidence: { game: id, seats, balances: [first, second] },
        },
      ];
}

type Change = {
  readonly person: string;
  readonly was: Rating;
  readonly is: Rating;
  readonly score: number | null;
};

function rightWay(changes: readonly Change[]): boolean {
  const equal = new Set(changes.map(({ was }) => was.rating)).size === 1;
  return changes.every(({ was, is, score }) => {
    if (score === null) return true;
    const moved = is.rating - was.rating;
    if (score === 0.5) return !equal || moved === 0;
    if (changes.length > 2 && !equal) return true;
    return score === 1 ? moved > 0 : moved < 0;
  });
}

function scoreOf(account: Account, person: string): number | null {
  const winners = winnersOf(account);
  const { standIns } = account;
  if (standIns.includes(person)) return 0;
  if (winners.includes(person)) return 1;
  if (standIns.length > 0) return winners.length === 0 ? 1 : null;
  return winners.length === 0 ? 0.5 : 0;
}

function ratingDoubts(
  account: Account,
  before: Facts,
  { after, pool }: { readonly after: Facts; readonly pool: string }
): readonly Doubt[] {
  const changes = account.seats.map(
    (person): Change => ({
      person,
      was: ratingIn(before, person, pool),
      is: ratingIn(after, person, pool),
      score: scoreOf(account, person),
    })
  );
  const evidence = { game: account.id, ending: account.ending, pool, changes };
  if (changes.some(({ was, is }) => is.games !== was.games + 1))
    return [
      {
        invariant: INVARIANT.ratings,
        claim:
          'a finished matched game is not rated once for each of its people',
        evidence,
      },
    ];
  return rightWay(changes)
    ? []
    : [
        {
          invariant: INVARIANT.ratings,
          claim: 'a rating moves the wrong way after a matched game',
          evidence,
        },
      ];
}

function firstPosition(
  { id, play }: Choice,
  games: TurnGames,
  position: string
): string {
  const rules = games.forControl(id);
  return play === 'live' ||
    play === 'setup' ||
    rules.configuration !== undefined
    ? position
    : (rules.matchedInitial?.() ?? rules.initial());
}

export function freshDoubts(
  account: Account,
  choice: Choice,
  { games, nowMs }: { readonly games: TurnGames; readonly nowMs: number }
): readonly Doubt[] {
  const { seats, position, rematchOf, id } = account;
  const { clock } = choice;
  const expected: Account = {
    id,
    choice: choice.id,
    seats,
    position: firstPosition(choice, games, position),
    history: '',
    version: 0,
    underWay: false,
    ready: choice.play === 'setup' ? [] : null,
    mover: choice.play === 'live' ? '' : (seats[0] ?? ''),
    sinceMs: nowMs,
    leftMs: clock.kind === 'none' ? [] : seats.map(() => clock.startMs),
    drawBy: [],
    standIns: [],
    turnDueMs: choice.turnMs === null ? null : nowMs + choice.turnMs,
    ending: null,
    rematchBy: [],
    rematchOf,
  };
  return sameAccount(expected, account) && seats.length === choice.seats
    ? []
    : [
        {
          invariant: INVARIANT.beginnings,
          claim: 'a matched game does not begin fresh',
          evidence: { expected, actual: account },
        },
      ];
}

export function unagreedRematch(
  rematch: Account,
  earlier: Account | null
): Doubt {
  return {
    invariant: INVARIANT.rematches,
    claim: 'a rematch begins although not everybody agreed',
    evidence: { rematch, earlier },
  };
}

export function passedOnDoubts(
  rematch: Account,
  earlier: Account
): readonly Doubt[] {
  const last = earlier.seats.at(-1) ?? '';
  const passedOn = [last, ...earlier.seats.slice(0, -1)];
  return rematch.choice === earlier.choice &&
    JSON.stringify(rematch.seats) === JSON.stringify(passedOn)
    ? []
    : [
        {
          invariant: INVARIANT.rematches,
          claim:
            'a rematch does not give everybody the next side at the same clock',
          evidence: { rematch, earlier, passedOn },
        },
      ];
}

export function ratingChanges(
  before: Facts,
  after: Facts,
  finished: readonly { readonly account: Account; readonly pool: string }[]
): readonly Doubt[] {
  const explained = new Set(
    finished.flatMap(({ account, pool }) =>
      account.seats.map((seat) => ratingKey(seat, pool))
    )
  );
  const moved = [...after.ratings].filter(([key, { rating, games }]) => {
    const was = before.ratings.get(key) ?? NEW_RATING;
    return (
      !explained.has(key) && (was.rating !== rating || was.games !== games)
    );
  });
  return [
    ...finished.flatMap(({ account, pool }) =>
      ratingDoubts(account, before, { after, pool })
    ),
    ...(moved.length === 0
      ? []
      : [
          {
            invariant: INVARIANT.ratings,
            claim: 'a rating moves without a matched game that finished',
            evidence: { moved, finished },
          },
        ]),
  ];
}
