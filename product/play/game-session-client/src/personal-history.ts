// @io-wall-ok locale
import { assert } from '@platform/assert-shared/singleton';

export type PersonalGame = {
  readonly id: string;
  readonly at: number;
  readonly game: string;
  readonly people: readonly string[];
  readonly result: 'won' | 'lost' | 'draw' | 'unscored';
  readonly timedOut: boolean;
  readonly imported: boolean;
  readonly colour?: string | undefined;
  readonly opening?: string | undefined;
  readonly variant?: string | undefined;
  readonly clock?: string | undefined;
  readonly strength?: string | undefined;
  readonly rating?: { pool: string; start: number; delta: number } | undefined;
};

function zero() {
  return { played: 0, won: 0, lost: 0, draw: 0, flags: 0, imported: 0 };
}
export type Score = ReturnType<typeof zero>;
type Groups = Map<string, Score>;
function summary() {
  return {
    total: zero(),
    groups: {
      game: new Map<string, Score>(),
      people: new Map<string, Score>(),
      colour: new Map<string, Score>(),
      opening: new Map<string, Score>(),
      clock: new Map<string, Score>(),
      strength: new Map<string, Score>(),
      pool: new Map<string, Score>(),
    },
    together: new Map<string, Groups>(),
  };
}
type Summary = ReturnType<typeof summary>;
export type Dimension = keyof Summary['groups'];

function add(score: Score, row: PersonalGame, by: 1 | -1) {
  score.played += by;
  if (row.result !== 'unscored') score[row.result] += by;
  if (row.result === 'lost' && row.timedOut) score.flags += by;
  if (row.imported) score.imported += by;
  assert.ok(score.played >= 0, 'only indexed games can be removed');
}

export function matchingScore(rows: readonly PersonalGame[]) {
  const score = zero();
  for (const row of rows) add(score, row, 1);
  return score;
}
function adjust(view: Summary, row: PersonalGame, by: 1 | -1) {
  function group(map: Groups, key: string | undefined) {
    if (!key) return;
    const score = map.get(key) ?? zero();
    add(score, row, by);
    if (score.played) map.set(key, score);
    else map.delete(key);
  }
  add(view.total, row, by);
  const { groups, together } = view;
  group(groups.game, row.game);
  group(groups.colour, row.colour);
  group(groups.clock, row.clock);
  group(groups.opening, row.opening);
  group(groups.strength, row.strength);
  group(groups.pool, row.rating?.pool);
  for (const person of new Set(row.people)) {
    group(groups.people, person);
    const games = together.get(person) ?? new Map<string, Score>();
    group(games, row.game);
    if (games.size) together.set(person, games);
    else together.delete(person);
  }
}

export function localDate(at: number) {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (v: number) => String(v).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ].join('-');
}

function fold(text: string) {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[’']/g, '')
    .toLowerCase();
}
const outcomes = {
  won: 'won win wins',
  lost: 'lost loss losses',
  draw: 'draw drawn draws',
  unscored: 'unscored',
};
function terms(row: PersonalGame) {
  return fold(
    [
      row.game,
      row.opening,
      row.variant,
      row.clock,
      row.colour,
      row.strength,
      row.rating?.pool,
      localDate(row.at),
      outcomes[row.result],
      row.imported ? 'imported' : '',
      row.timedOut && row.result === 'lost' ? 'timeout on time' : '',
    ].join(' ')
  );
}

export function createPersonalIndex() {
  const view = summary();
  const indexed = new Map<string, PersonalGame>();
  const text = new WeakMap<PersonalGame, string>();
  function replace(rows: readonly PersonalGame[]) {
    const seen = new Set<string>();
    for (const row of rows) {
      assert.ok(!seen.has(row.id), 'history ids must be unique across sources');
      seen.add(row.id);
      const previous = indexed.get(row.id);
      if (row === previous) continue;
      if (previous) adjust(view, previous, -1);
      indexed.set(row.id, row);
      adjust(view, row, 1);
      text.set(row, terms(row));
    }
    for (const [key, previous] of indexed) {
      if (seen.has(key)) continue;
      adjust(view, previous, -1);
      indexed.delete(key);
    }
    return { ...view, rows, text };
  }
  return { replace };
}
export type PersonalHistory = ReturnType<
  ReturnType<typeof createPersonalIndex>['replace']
>;

export function findGames(
  view: PersonalHistory,
  query: string,
  names: ReadonlyMap<string, string>,
  filter?: { by: Dimension; key: string }
) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length && !filter) return view.rows;
  const players = new Map<string, string>();
  for (const [id, name] of names) players.set(id, fold(name));
  const checks = words.map((word) => {
    if (['win', 'wins', 'won'].includes(word))
      return (row: PersonalGame) => row.result === 'won';
    if (['lost', 'loss', 'losses'].includes(word))
      return (row: PersonalGame) => row.result === 'lost';
    if (['draw', 'draws', 'drawn'].includes(word))
      return (row: PersonalGame) => row.result === 'draw';
    if (word === 'timeout' || word === 'time')
      return (row: PersonalGame) => row.timedOut && row.result === 'lost';
    if (word === 'imported') return (row: PersonalGame) => row.imported;
    const needle = word.replace(/^@/, '');
    return (row: PersonalGame) =>
      (view.text.get(row)?.includes(word) ?? false) ||
      row.people.some((id) => players.get(id)?.includes(needle));
  });
  return view.rows.filter((row) => {
    if (filter) {
      const { by, key } = filter;
      if (
        by === 'people'
          ? !row.people.includes(key)
          : (by === 'pool' ? row.rating?.pool : row[by]) !== key
      )
        return false;
    }
    return checks.every((check) => check(row));
  });
}

export function ratingTrend(rows: readonly PersonalGame[], pool: string) {
  const points = rows
    .filter((row) => row.rating?.pool === pool)
    .sort((a, b) => a.at - b.at);
  const values: number[] = [];
  let net = 0;
  for (const { rating } of points) {
    if (!rating) continue;
    values.push(rating.start);
    net += rating.delta;
  }
  return { values, net };
}
