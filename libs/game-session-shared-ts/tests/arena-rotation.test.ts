import { expect, test } from 'bun:test';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createArenaRotation } from '../src/arena-rotation';

const roster = Array.from('ZAGBFCHD');

function spread(counts: number[]) {
  return Math.max(...counts) - Math.min(...counts);
}

function pairCounts(players: string[]) {
  const meetings = new Map<string, number>();
  for (const a of players)
    for (const b of players) if (a < b) meetings.set(a + b, 0);
  return meetings;
}

function checkAppearances(table: string[], uses: Map<string, number[]>) {
  for (const [seat, id] of table.entries()) {
    const counts = present(uses.get(id), 'registered player');
    counts[seat] = (counts[seat] ?? 0) + 1;
    expect(spread(counts)).toBeLessThanOrEqual(1);
  }
  const games = [...uses.values()].map((counts) =>
    counts.reduce((a, b) => a + b, 0)
  );
  expect(spread(games)).toBeLessThanOrEqual(1);
}

function checkRotation(players: string[], seats: number) {
  const rotation = createArenaRotation(players, seats);
  const replay = createArenaRotation(players, seats);
  const uses = new Map(players.map((id) => [id, Array<number>(seats).fill(0)]));
  const meetings = pairCounts(players);
  const coverage = seats === 2 ? meetings.size : 2 * players.length;

  expect(rotation.next()).toEqual(players.slice(0, seats));
  for (let game = 0; game < 120; game++) {
    const table = rotation.next();
    expect(rotation.next()).toEqual(table);
    expect(table).toHaveLength(seats);
    expect(new Set(table).size).toBe(seats);
    checkAppearances(table, uses);
    for (const pair of pairCounts(table).keys())
      meetings.set(pair, (meetings.get(pair) ?? 0) + 1);
    if (seats === 2)
      expect(spread([...meetings.values()])).toBeLessThanOrEqual(1);
    if (game + 1 === coverage)
      expect(Math.min(...meetings.values())).toBeGreaterThan(0);
    rotation.played(table);
    replay.played([...table]);
  }
  expect(replay.next()).toEqual(rotation.next());
}

test.each([2, 3, 4])(
  'balances appearances and seats at every stopping point with %i seats',
  (seats) => {
    for (let size = seats; size <= 8; size++)
      checkRotation(roster.slice(0, size), seats);
  }
);

test.each([2, 3, 4, 5, 6, 7, 8])(
  'each pair swaps seats on every rematch with %i entrants',
  (size) => {
    const players = roster.slice(0, size);
    const rotation = createArenaRotation(players, 2);
    const pairs = pairCounts(players).size;
    let previous = new Map<string, string[]>();
    for (let cycle = 0; cycle < 4; cycle++) {
      const current = new Map<string, string[]>();
      for (let game = 0; game < pairs; game++) {
        const table = rotation.next();
        const key = table.toSorted().join('');
        if (cycle > 0) {
          const prior = present(previous.get(key), 'previous meeting');
          expect(table).toEqual(prior.toReversed());
        }
        current.set(key, table);
        rotation.played(table);
      }
      expect(current.size).toBe(pairs);
      previous = current;
    }
  }
);

test('two entrants swap every counted game and previews cannot change the draw', () => {
  const rotation = createArenaRotation(['Z', 'A'], 2);
  for (let game = 0; game < 12; game++) {
    const expected = game % 2 ? ['A', 'Z'] : ['Z', 'A'];
    rotation.next().reverse();
    expect(rotation.next()).toEqual(expected);
    rotation.played(expected);
  }
});

test.each([
  ['ABCDEFG', 'A'],
  ['ABCDEFGH', 'FB'],
  ['ABCDEFGH', 'AHC'],
])(
  'duels on %s follow the remaining roster after pregame withdrawals of %s',
  (ids, departures) => {
    const players = Array.from(ids);
    const withdrawn = Array.from(departures);
    const active = players.filter((id) => !withdrawn.includes(id));
    const rotation = createArenaRotation(players, 2);
    const direct = createArenaRotation(active, 2);
    const pairs = pairCounts(active).size;
    expect(rotation.next()).toEqual(players.slice(0, 2));
    for (let cycle = 0; cycle < 2; cycle++) {
      const meetings = new Set<string>();
      for (let game = 0; game < pairs; game++) {
        const table = rotation.next(withdrawn);
        expect(table).toEqual(direct.next());
        meetings.add(table.toSorted().join(''));
        rotation.played(table);
        direct.played(table);
      }
      expect(meetings.size).toBe(pairs);
    }
  }
);

test('when an unseated player leaves mid-round, the others still get their first duel', () => {
  const rotation = createArenaRotation(Array.from('ABCDEFGH'), 2);
  for (const pair of ['AB', 'CD']) {
    const table = rotation.next(['H']);
    expect(table).toEqual(Array.from(pair));
    rotation.played(table);
  }
  expect(rotation.next(['H', 'E']).toSorted()).toEqual(['F', 'G']);
});

test.each([3, 4, 5, 6, 7, 8])(
  'duels keep reversing rematches when a roster of %i shrinks',
  (size) => {
    const players = roster.slice(0, size);
    const rotation = createArenaRotation(players, 2);
    const previous = new Map<string, string[]>();
    const appearances = new Map(players.map((id) => [id, 0]));
    function play(withdrawn: string[]) {
      const table = rotation.next(withdrawn);
      expect(rotation.next(withdrawn)).toEqual(table);
      expect(table).toHaveLength(2);
      const key = table.toSorted().join('');
      const prior = previous.get(key);
      if (prior) expect(table).toEqual(prior.toReversed());
      previous.set(key, table);
      for (const id of table) {
        expect(withdrawn).not.toContain(id);
        appearances.set(id, present(appearances.get(id), 'player') + 1);
      }
      expect(spread([...appearances.values()])).toBeLessThanOrEqual(1);
      rotation.played(table);
      return key;
    }
    play([]);
    for (let count = size - 1; count >= 2; count--) {
      const withdrawn = players.slice(count);
      appearances.delete(present(players[count], 'departing player'));
      const pairs = pairCounts(players.slice(0, count));
      const played = new Set<string>();
      for (let game = 0; game < pairs.size * 3; game++)
        played.add(play(withdrawn));
      expect(played.size).toBe(pairs.size);
    }
    expect(rotation.next(players.slice(1))).toEqual([]);
  }
);

function checkReturn(players: string[], withdrawn: string[], pause: number) {
  const roster = [...players, ...withdrawn];
  const draw = createArenaRotation(roster, 2);
  const replay = createArenaRotation(roster, 2);
  const previous = new Map<string, string[]>();
  const appearances = new Map(players.map((id) => [id, 0]));
  function play(paused: string[] = []) {
    const excluded = [...withdrawn, ...paused];
    const table = excluded.length ? draw.next(excluded) : draw.next();
    expect(table).toEqual(replay.next(excluded));
    expect(table).toHaveLength(2);
    const pair = table.toSorted().join('');
    const prior = previous.get(pair);
    if (prior) expect(table).toEqual(prior.toReversed());
    previous.set(pair, table);
    for (const id of table) {
      expect(excluded).not.toContain(id);
      appearances.set(id, present(appearances.get(id), 'player') + 1);
    }
    draw.played(table);
    replay.played([...table]);
    return pair;
  }
  for (let game = 0; game < Math.ceil(roster.length / 2); game++) play();
  for (let game = 0; game < pause; game++) {
    draw.next();
    play(players.slice(0, 1));
  }
  const pairs = pairCounts(players).size;
  const after = new Set<string>();
  for (let game = 1; game <= pairs * 3; game++) {
    after.add(play());
    if (game >= 2 * pause)
      expect(spread([...appearances.values()])).toBeLessThanOrEqual(1);
  }
  expect(after.size).toBe(pairs);
}

test.each([3, 4, 5, 6, 7, 8])(
  'all %i duelists meet after a pause and reverse seats on every rematch',
  (size) => {
    const players = roster.slice(0, size);
    for (let pause = 1; pause <= 4; pause++) {
      checkReturn(players, [], pause);
      if (size < 8) checkReturn(players, ['X'], pause);
    }
  }
);

test.each([2, 3, 4])(
  'too few active players pause a %i-seat draw without advancing it',
  (seats) => {
    const draw = createArenaRotation(roster, seats);
    const expected = createArenaRotation(roster, seats);
    for (let game = 0; game < 12; game++) {
      expect(draw.next(roster.slice(seats - 1))).toEqual([]);
      expect(draw.next(roster)).toEqual([]);
      const table = draw.next();
      expect(table).toEqual(expected.next());
      draw.played(table);
      expected.played(table);
    }
  }
);

test.each([2, 3, 4])(
  'a %i-seat draw rebalances overlapping pauses from played tables alone',
  (seats) => {
    const draw = createArenaRotation(roster, seats);
    const replay = createArenaRotation(roster, seats);
    const appearances = new Map(roster.map((id) => [id, 0]));
    function play(excluded: string[]) {
      const table = draw.next(excluded);
      expect(table).toHaveLength(seats);
      for (const id of table) {
        expect(excluded).not.toContain(id);
        appearances.set(id, present(appearances.get(id), 'player') + 1);
      }
      draw.played(table);
      replay.played([...table]);
    }
    for (const paused of ['ZA', 'Z', 'G', 'AB', '', 'ZFG', 'G'])
      play(Array.from(paused));
    for (let game = 0; game < 24; game++) {
      expect(draw.next()).toEqual(replay.next());
      play([]);
      if (game >= roster.length)
        expect(spread([...appearances.values()])).toBeLessThanOrEqual(1);
    }
  }
);

test('invalid rosters and seat counts yield no draw', () => {
  for (const seats of [0, 1, 2.5, 5])
    expect(createArenaRotation(roster, seats).next()).toEqual([]);
  for (const players of [
    [],
    ['A', 'B'],
    ['A', '', 'C'],
    ['A', 'B', 'A'],
    [...roster, 'I'],
  ])
    expect(createArenaRotation(players, 3).next()).toEqual([]);
});
