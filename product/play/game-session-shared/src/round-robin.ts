import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';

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
