import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';

export type SwissRound = { groups: string[][]; byes: string[] };

type Cost = { meetings: number; spread: number; repeatedSeats: number };
type Table = Cost & { group: string[] };
type Candidate = SwissRound & Cost & { next: number };

function selections(
  players: readonly string[],
  size: number,
  order: 'registration' | 'any'
) {
  let choices: string[][] = [[]];
  for (let seat = 0; seat < size; seat++) {
    choices = choices.flatMap((group) => {
      const last = group.at(-1);
      const available =
        order === 'any'
          ? players.filter((player) => !group.includes(player))
          : players.slice(last === undefined ? 0 : players.indexOf(last) + 1);
      return available.map((player) => [...group, player]);
    });
  }
  return choices;
}

function bestSeats(players: string[], previous: readonly string[][]) {
  if (!previous.length) return { group: players, repeatedSeats: 0 };
  let best = { group: players, repeatedSeats: Infinity };
  for (const group of selections(players, players.length, 'any')) {
    let repeatedSeats = 0;
    for (const old of previous)
      repeatedSeats += group.filter((player, i) => old[i] === player).length;
    if (repeatedSeats < best.repeatedSeats) best = { group, repeatedSeats };
    if (repeatedSeats === 0) break;
  }
  return best;
}

function possibleTables(
  players: readonly string[],
  seats: number,
  previous: readonly string[][],
  points: ReadonlyMap<string, number>
) {
  const tables: Table[] = [];
  for (const group of selections(players, seats, 'registration')) {
    const overlaps = previous.map(
      (old) => group.filter((player) => old.includes(player)).length
    );
    if (overlaps.includes(seats)) continue;
    const meetings = overlaps.reduce((sum, n) => sum + (n * (n - 1)) / 2, 0);
    const scores = group.map((player) => points.get(player) ?? 0);
    const spread = Math.max(...scores) - Math.min(...scores);
    tables.push({ ...bestSeats(group, previous), meetings, spread });
  }
  return tables;
}

function addTable(candidate: Candidate, tables: Table[]): Candidate[] {
  const options: Candidate[] = [];
  for (let i = candidate.next; i < tables.length; i++) {
    const table = present(tables[i], 'candidate table');
    if (!table.group.every((person) => candidate.byes.includes(person)))
      continue;
    options.push({
      next: i + 1,
      groups: [...candidate.groups, table.group],
      byes: candidate.byes.filter((person) => !table.group.includes(person)),
      meetings: candidate.meetings + table.meetings,
      spread: candidate.spread + table.spread,
      repeatedSeats: candidate.repeatedSeats + table.repeatedSeats,
    });
  }
  return options;
}

function validateRoster(
  players: readonly string[],
  seats: number,
  rounds: readonly SwissRound[]
) {
  if (
    ![2, 3, 4].includes(seats) ||
    players.length > 8 ||
    new Set(players).size !== players.length ||
    rounds.length >= 3
  )
    throw new RangeError('Invalid Swiss roster or round');
}

export function swissPairings(
  players: readonly string[],
  seats: number,
  rounds: readonly SwissRound[],
  points: ReadonlyMap<string, number>
): SwissRound {
  validateRoster(players, seats, rounds);
  if (players.length < 2 * seats)
    throw new RangeError('Invalid Swiss roster or round');
  assert.inRange(seats, 2, 4, 'Swiss seat count must be between 2 and 4');
  const count = Math.floor(players.length / seats);
  assert.inRange(count, 2, 4, 'Swiss table count must be between 2 and 4');
  return present(
    drawSwiss(players, { seats, count }, rounds, points),
    'a fresh Swiss pairing'
  );
}

export function remainingSwissPairings(
  players: readonly string[],
  seats: number,
  rounds: readonly SwissRound[],
  points: ReadonlyMap<string, number>
): SwissRound | null {
  validateRoster(players, seats, rounds);
  assert.inRange(seats, 2, 4, 'Swiss seat count must be between 2 and 4');
  if (players.length < seats) return null;
  const count = Math.floor(players.length / seats);
  return drawSwiss(players, { seats, count }, rounds, points);
}

function drawSwiss(
  players: readonly string[],
  { seats, count }: { seats: number; count: number },
  rounds: readonly SwissRound[],
  points: ReadonlyMap<string, number>
): SwissRound | null {
  assert.inRange(count, 1, 4, 'Swiss table count must be between 1 and 4');
  if (
    !rounds.length &&
    new Set(players.map((p) => points.get(p) ?? 0)).size === 1
  ) {
    const groups = Array.from({ length: count }, (_, i) =>
      players.slice(i * seats, (i + 1) * seats)
    );
    return { groups, byes: players.slice(count * seats) };
  }
  const previous = rounds.flatMap((round) => round.groups);
  const tables = possibleTables(players, seats, previous, points);
  let candidates: Candidate[] = [
    {
      next: 0,
      groups: [],
      byes: [...players],
      meetings: 0,
      spread: 0,
      repeatedSeats: 0,
    },
  ];
  for (let i = 0; i < count; i++)
    candidates = candidates.flatMap((candidate) => addTable(candidate, tables));
  const pastByes = rounds.flatMap((round) => round.byes);
  const ranked = candidates.map((candidate) => ({
    ...candidate,
    previousByes: pastByes.filter((p) => candidate.byes.includes(p)).length,
    byePoints: candidate.byes.reduce((sum, p) => sum + (points.get(p) ?? 0), 0),
  }));
  ranked.sort(
    (a, b) =>
      a.previousByes - b.previousByes ||
      a.byePoints - b.byePoints ||
      a.meetings - b.meetings ||
      a.spread - b.spread ||
      a.repeatedSeats - b.repeatedSeats
  );
  const best = ranked[0];
  return best ? { groups: best.groups, byes: best.byes } : null;
}

function pairs(players: readonly string[]) {
  const ring: (string | undefined)[] = players.slice(1);
  if (players.length % 2) ring.push(undefined);
  const first = present(players[0], 'first entrant');
  const rounds: string[][][] = [];
  for (let turn = 0; turn < ring.length; turn++) {
    const groups: string[][] = [];
    for (let i = 0; i <= Math.floor(ring.length / 2); i++) {
      const a = i === 0 ? first : ring[i];
      const b = i === 0 ? ring[0] : ring[ring.length - i];
      if (a && b) groups.push(balancedSeats(players, [a, b]));
    }
    rounds.push(groups);
    ring.push(ring.shift());
  }
  return rounds;
}

export function roundRobin(players: readonly string[], size: number) {
  if (
    new Set(players).size !== players.length ||
    players.length > 6 ||
    ![2, 3, 4].includes(size)
  )
    throw new RangeError('Invalid round robin roster or table size');
  assert.inRange(size, 2, 4, 'round robin seat count');
  if (players.length < size) return [];
  if (size === 2) return pairs(players);
  const groups: string[][] = [[]];
  for (const person of players) {
    const next = groups
      .filter((g) => g.length < size)
      .map((g) => [...g, person]);
    groups.push(...next);
  }
  const rounds: string[][][] = [];
  for (const group of groups) {
    if (group.length !== size) continue;
    const round = rounds.find((tables) =>
      tables.every((table) => table.every((p) => !group.includes(p)))
    );
    const people = balancedSeats(players, group);
    if (round) round.push(people);
    else rounds.push([people]);
  }
  return rounds;
}

function balancedSeats(players: readonly string[], group: string[]) {
  const distance = (person: string, first: string) => {
    assert.positiveInteger(
      players.length,
      'balancedSeats requires a non-empty player roster'
    );
    return (
      (players.indexOf(person) - players.indexOf(first) + players.length) %
      players.length
    );
  };
  const rotation = group.map((first, i) => {
    const order = [...group.slice(i), ...group.slice(0, i)];
    return { order, key: order.map((p) => distance(p, first)).join(',') };
  });
  return rotation.reduce((best, choice) =>
    choice.key < best.key ? choice : best
  ).order;
}
