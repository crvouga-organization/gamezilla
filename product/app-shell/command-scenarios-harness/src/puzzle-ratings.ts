import { assert } from '@platform/assert-shared/singleton';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type {
  Contents,
  Row,
  Trace,
} from '@product/command-contents-harness/database';
import { plain } from '@product/command-contents-harness/database';
import { oneOf, weighted } from '@product/product-server-harness/arguments';
import { fieldsIn } from '@product/product-server-harness/commands';
import {
  atEveryMoment,
  type Breach,
  type Case,
  type CommandInvariant,
  casesIn,
  firstOf,
} from './cases';
import type { Asked } from './envelopes';
import type { Moment } from './moments';
import { ordersOf } from './moments';
import type { World } from './world';

type Skill = {
  readonly rating: number;
  readonly deviation: number;
  readonly volatility: number;
};
type Strength = Omit<Skill, 'volatility'>;

const NEW_SOLVER: Skill = { rating: 1_500, deviation: 350, volatility: 0.06 };
const LOWEST = 400;
const HIGHEST = 3_000;
const SUREST = 30;
const FULL_CREDIT = 1_000;
const HALF_CREDIT = 500;
const POINTS_PER_UNIT = 173.7178;
const CHANGE_OF_VOLATILITY = 0.5;
const WIDEST_SEARCH = 12;
const HALVINGS = 60;
const MICROS = 1_000_000;
const ROUNDED = 1;

function parted(whole: number, by: number): number {
  assert.positive(by, 'a rating is divided by something above zero');
  return whole / by;
}

const within = (value: number, least: number, most: number): number =>
  Math.min(most, Math.max(least, value));

type Surprise = {
  readonly deviation: number;
  readonly variance: number;
  readonly improvement: number;
  readonly volatility: number;
};

function volatilityAfter(surprise: Surprise): number {
  const { deviation, variance, improvement, volatility } = surprise;
  const start = Math.log(volatility ** 2);
  const spread = deviation ** 2 + variance;
  const isTooLow = (guess: number): boolean => {
    const square = Math.exp(guess);
    const pull = parted(
      square * (improvement ** 2 - spread - square),
      2 * (spread + square) ** 2
    );
    return pull > (guess - start) / CHANGE_OF_VOLATILITY ** 2;
  };
  let [low, high] = [start - WIDEST_SEARCH, start + WIDEST_SEARCH];
  for (let step = 0; step < HALVINGS; step += 1) {
    const middle = (low + high) / 2;
    if (isTooLow(middle)) low = middle;
    else high = middle;
  }
  return Math.exp(low / 2);
}

function skillAfter(
  { rating, deviation, volatility }: Skill,
  puzzle: Strength,
  credit: number
): Skill {
  const own = deviation / POINTS_PER_UNIT;
  const other =
    within(puzzle.deviation, SUREST, NEW_SOLVER.deviation) / POINTS_PER_UNIT;
  const weight = parted(1, Math.sqrt(1 + 3 * parted(other, Math.PI) ** 2));
  const lead =
    (rating - within(puzzle.rating, LOWEST, HIGHEST)) / POINTS_PER_UNIT;
  const expected = 1 / (1 + Math.exp(-weight * lead));
  const variance = parted(1, weight ** 2 * expected * (1 - expected));
  const surplus = weight * (credit / FULL_CREDIT - expected);
  const next = volatilityAfter({
    deviation: own,
    variance,
    improvement: variance * surplus,
    volatility,
  });
  const precision = parted(1, own ** 2 + next ** 2) + parted(1, variance);
  const mostEarned = credit === FULL_CREDIT ? HIGHEST : rating;
  return {
    rating: within(
      rating + parted(POINTS_PER_UNIT * surplus, precision),
      LOWEST,
      mostEarned
    ),
    deviation: within(
      parted(POINTS_PER_UNIT, Math.sqrt(precision)),
      SUREST,
      NEW_SOLVER.deviation
    ),
    volatility: next,
  };
}

const EVENTS = 'chess_puzzle_rating_events';
const PROFILES = 'chess_puzzle_profiles';
const ACTIVITY = 'chess_puzzle_interactions';
const RATE = 'ratePuzzleAttempt';

const rowsIn = (contents: Contents, table: string): readonly Row[] => [
  ...(contents.get(table)?.values() ?? []),
];

function skillIn(contents: Contents, owner: unknown): Skill {
  const row = rowsIn(contents, PROFILES).find(
    ({ owner_id: id }) => id === owner
  );
  return row === undefined
    ? NEW_SOLVER
    : {
        rating: Number(row['rating']),
        deviation: Number(row['rating_deviation']),
        volatility: Number(row['volatility_micros']) / MICROS,
      };
}

const isLike = (one: Skill, other: Skill): boolean =>
  Math.abs(one.rating - other.rating) <= ROUNDED &&
  Math.abs(one.deviation - other.deviation) <= ROUNDED &&
  Math.abs(one.volatility - other.volatility) * MICROS <= 2 * ROUNDED;

const toldSkill = ({ rating, deviation, volatility }: Skill): string =>
  `${rating.toFixed(1)} ± ${deviation.toFixed(1)} (volatility ${volatility.toFixed(6)})`;

const before = (event: Row): Strength => ({
  rating: Number(event['rating_before']),
  deviation: Number(event['rating_deviation_before']),
});

const after = (event: Row): Skill => ({
  rating: Number(event['rating_after']),
  deviation: Number(event['rating_deviation_after']),
  volatility: Number(event['volatility_micros_after']) / MICROS,
});

function wrongStep(
  contents: Contents,
  skill: Skill,
  event: Row
): string | null {
  const id = String(event['puzzle_id']);
  const puzzle = contents.get('chess_puzzles')?.get(id);
  const credit = Number(event['score_permille']);
  const from = before(event);
  if (puzzle === undefined) return `${id} is not in the catalogue`;
  const strength = {
    rating: Number(puzzle['rating']),
    deviation: Number(puzzle['rating_deviation']),
  };
  if (Number(event['puzzle_rating']) !== strength.rating)
    return `${id} is rated ${String(strength.rating)}, but counted as ${String(event['puzzle_rating'])}`;
  if (from.rating !== skill.rating || from.deviation !== skill.deviation)
    return `${id} counted from ${String(from.rating)}, but the rating was ${toldSkill(skill)}`;
  const gain = after(event).rating - from.rating;
  if (credit === FULL_CREDIT ? gain < 0 : gain > 0)
    return `${id} with ${String(credit)} of 1000 points changed the rating by ${String(gain)}`;
  const fair = skillAfter(skill, strength, credit);
  return isLike(fair, after(event))
    ? null
    : `${id} with ${String(credit)} of 1000 points led from ${toldSkill(skill)} to ${toldSkill(after(event))} instead of ${toldSkill(fair)}`;
}

function wrongCourse(
  { before: earlier, after: later }: Moment,
  owner: unknown,
  events: readonly Row[]
): string | null {
  let skill = skillIn(earlier, owner);
  for (const event of events) {
    const wrong = wrongStep(later, skill, event);
    if (wrong !== null) return wrong;
    skill = after(event);
  }
  const kept = skillIn(later, owner);
  const isKept =
    kept.rating === skill.rating &&
    kept.deviation === skill.deviation &&
    kept.volatility === skill.volatility;
  return isKept
    ? null
    : `${String(events.length)} new results lead to ${toldSkill(skill)}, but the rating is ${toldSkill(kept)}`;
}

const MARKS: ReadonlySet<string> = new Set(['deleted_at', 'updated_at']);

const isKeptFor = ({
  before: old,
  after: row,
}: Moment['changes'][number]): boolean =>
  row !== null &&
  row['owner_id'] !== null &&
  (old === null ||
    Object.keys(row).some(
      (column) =>
        !MARKS.has(column) && plain(row[column]) !== plain(old[column])
    ));

function unfairRating(moment: Moment): Breach {
  const changes = moment.changes.filter(
    (change) =>
      (change.table === EVENTS || change.table === PROFILES) &&
      isKeptFor(change)
  );
  const rewritten = changes.filter(
    (change) => change.table === EVENTS && change.before !== null
  );
  const owners = new Set(changes.map(({ after: row }) => row?.['owner_id']));
  const wrong = [...owners].flatMap((owner): readonly Trace[] => {
    const added = changes.flatMap(({ table, after: row }) =>
      table === EVENTS && row !== null && row['owner_id'] === owner ? [row] : []
    );
    const problems = ordersOf(added).map((events) =>
      wrongCourse(moment, owner, events)
    );
    const [first = null] = problems;
    return first === null || problems.includes(null)
      ? []
      : [{ place: PROFILES, text: first }];
  });
  return firstOf([
    ...rewritten.map(({ id }) => ({
      place: EVENTS,
      text: `the result ${id} was already counted and changed`,
    })),
    ...wrong,
  ]);
}

const CREDITS: ReadonlyMap<unknown, readonly number[]> = new Map([
  ['solved', [HALF_CREDIT, FULL_CREDIT]],
  ['failed', [0, HALF_CREDIT]],
  ['abandoned', [0]],
]);

const placeOf = (row: Row): number => Number(row['activity_order']);

function movesPlayed(contents: Contents, event: Row): string {
  const rows = rowsIn(contents, ACTIVITY)
    .filter(
      (row) =>
        row['owner_id'] === event['owner_id'] &&
        row['puzzle_id'] === event['puzzle_id']
    )
    .toSorted((one, other) => placeOf(one) - placeOf(other));
  const start = rows.findLastIndex(({ kind }) => kind === 'started');
  return rows
    .slice(start + 1)
    .flatMap(({ kind, uci }) => (kind === 'moved' ? [String(uci)] : []))
    .join(' ');
}

function solutionOf(contents: Contents, event: Row): string {
  const row = contents.get('chess_puzzles')?.get(String(event['puzzle_id']));
  return String(row?.['moves'])
    .split(' ')
    .filter((_, index) => index % 2 === 1)
    .join(' ');
}

function unearned(moment: Moment, event: Row, sent: readonly Case[]) {
  const { before: earlier, after: later } = moment;
  const credit = Number(event['score_permille']);
  const outcome = event['outcome'];
  const told = `${String(event['puzzle_id'])} counted as ${String(outcome)}`;
  if (CREDITS.get(outcome)?.includes(credit) !== true)
    return `${told} with ${String(credit)} of 1000 points`;
  const isNoted = rowsIn(later, ACTIVITY).some(
    (row) =>
      row['owner_id'] === event['owner_id'] &&
      row['puzzle_id'] === event['puzzle_id'] &&
      row['kind'] === outcome
  );
  if (!isNoted) return `${told}, but no attempt ended like this`;
  const [only, ...others] = sent;
  if (only === undefined || others.length > 0 || outcome === 'abandoned')
    return null;
  const solution = solutionOf(earlier, event);
  const isSolved =
    movesPlayed(earlier, event) === solution ||
    (outcome === 'solved' && only.envelope.args.includes(solution));
  return isSolved === (outcome === 'solved')
    ? null
    : `${told} after the moves "${movesPlayed(earlier, event)}", the solution is "${solution}"`;
}

function otherResult({ moment, envelope, isApplied }: Case): string | null {
  if (envelope.name !== RATE || !isApplied || moment.kind !== 'saves')
    return null;
  const { ownerId, attemptKey, puzzleId, outcome } = fieldsIn(envelope.args);
  const row = moment.after
    .get(ACTIVITY)
    ?.get(`${String(ownerId)}|${String(attemptKey)}`);
  return row !== undefined &&
    row['puzzle_id'] === puzzleId &&
    row['kind'] === outcome
    ? null
    : `${String(puzzleId)} ${String(outcome)} was confirmed, but the attempt is kept as ${String(row?.['puzzle_id'])} ${String(row?.['kind'])}`;
}

function sharedPlace({ changes, after: later }: Moment): string | null {
  const [ended] = changes.filter(
    ({ table, before: row, after: added }) =>
      table === ACTIVITY && row === null && CREDITS.has(added?.['kind'])
  );
  const { owner_id: owner, puzzle_id: puzzle } = ended?.after ?? {};
  const places = rowsIn(later, ACTIVITY).flatMap((row) =>
    row['owner_id'] === owner &&
    row['puzzle_id'] === puzzle &&
    CREDITS.has(row['kind'])
      ? [placeOf(row)]
      : []
  );
  return new Set(places).size === places.length
    ? null
    : `two results of ${String(puzzle)} have the same place in the order of the attempts`;
}

function unearnedResult(moment: Moment, { gone }: World): Breach {
  const sent = casesIn(moment).filter(({ device }) => !gone.has(device.person));
  const added = moment.changes.flatMap(
    ({ table, before: row, after: event }) =>
      table === EVENTS && row === null && event !== null ? [event] : []
  );
  const problems = [
    ...added.map((event) => unearned(moment, event, sent)),
    ...sent.map(otherResult),
    sharedPlace(moment),
  ];
  return firstOf(
    problems.flatMap((text) => (text === null ? [] : [{ place: EVENTS, text }]))
  );
}

const PUZZLES = {
  timing: 'step',
  domain: 'persistence',
  needs: ['virtualTime'],
  guarantee: 'safety',
  severity: 'high',
  basis: 'product/play/specs/puzzle-rating.feature',
} as const;

export const PUZZLE_INVARIANTS: readonly CommandInvariant[] = [
  {
    ...PUZZLES,
    id: 'commands.a-puzzle-moves-the-rating-once-and-fairly',
    contract:
      'The first result of a puzzle moves the puzzle rating once, by the rules of Glicko-2 and by the strength that the catalogue gives, not the request. Full credit never lowers the rating and anything less never raises it. Nothing else moves it.',
    scope: 'every puzzle rating that a command changes',
    evidence:
      'the new results, the rating before and after, and our own calculation',
    trust: 'proven',
    ...atEveryMoment('a puzzle rating moved wrongly', unfairRating),
  },
  {
    ...PUZZLES,
    id: 'commands.a-puzzle-result-is-earned',
    contract:
      'A puzzle counts as solved only after its solution was played, with the credit that its outcome allows. An attempt keeps its first result, and whoever sends another one is refused.',
    scope: 'every result of a puzzle that a command stores or confirms',
    evidence: 'the moves, the kept attempt and the answer',
    trust: 'proven',
    ...atEveryMoment('a puzzle result was not earned', unearnedResult),
  },
];

const RATED_PUZZLES = ['chess-puzzle-1', 'chess-puzzle-2'] as const;
const LAST_MOVE = 'a7a6';
const RESULTS = ['solved', 'failed', 'abandoned'] as const;
const ALL_CREDITS = [0, 500, 1_000] as const;

export type PuzzleResult = {
  readonly puzzleId: string;
  readonly outcome: string;
  readonly scorePermille: number;
  readonly puzzleRating: number;
  readonly puzzleRatingDeviation: number;
};

export function puzzleResult(rng: Rng): PuzzleResult {
  const [outcome, scorePermille] = weighted<[string, number]>(rng, [
    [35, () => ['solved', 1_000]],
    [15, () => ['solved', 500]],
    [15, () => ['failed', 500]],
    [10, () => ['abandoned', 0]],
    [25, () => [oneOf(rng, RESULTS), oneOf(rng, ALL_CREDITS)]],
  ]);
  return {
    puzzleId: oneOf(rng, RATED_PUZZLES),
    outcome,
    scorePermille,
    puzzleRating: oneOf(rng, [400, 1_500, 2_600]),
    puzzleRatingDeviation: oneOf(rng, [30, 80, 350]),
  };
}

export function playOf(
  { puzzleId, puzzleRating, outcome }: PuzzleResult,
  nowMs: number
): readonly Asked[] {
  const activity = {
    interactionId: { '#fresh': 0 },
    ownerId: { '#oneself': 0 },
    puzzleId,
    puzzleRating,
    solveIdx: 0,
  };
  const quota = 'puzzle.rated.solve';
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const charge = `${quota}:${puzzleId}:${today}`;
  const uci = outcome === 'solved' ? LAST_MOVE : 'h7h6';
  return [
    {
      name: 'consumeQuota',
      recipe: { id: charge, quota, idempotencyKey: charge },
    },
    {
      name: 'appendPuzzleInteraction',
      recipe: { ...activity, kind: 'started' },
    },
    {
      name: 'appendPuzzleInteraction',
      recipe: { ...activity, kind: 'moved', uci },
    },
  ];
}

export const ratingOf = (result: PuzzleResult, attemptKey: string): Asked => ({
  name: RATE,
  recipe: { ...result, attemptKey, ownerId: { '#oneself': 0 }, solveIdx: 0 },
});
