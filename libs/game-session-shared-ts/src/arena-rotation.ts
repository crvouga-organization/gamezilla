import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';

function duel(size: number, game: number) {
  assert.inRange(size, 2, 8, 'arena duel roster size must be between 2 and 8');
  const cycle = (size * (size - 1)) / 2;
  assert.positiveInteger(cycle, 'arena duel cycle length must be positive');
  const rematch = Math.floor(game / cycle) % 2 === 1;
  const index = game % cycle;
  if (size % 2) {
    const stride = 1 + Math.floor(index / size);
    const first = (2 * index * stride) % size;
    const second = (first + stride) % size;
    return rematch ? [second, first] : [first, second];
  }

  const ring = size - 1;
  const halfSize = size / 2;
  assert.positiveInteger(ring, 'arena duel ring size must be positive');
  assert.positiveInteger(halfSize, 'arena duel half-size must be positive');
  const firstRound = rematch ? ring - 1 : 0;
  const round = (firstRound + Math.floor(index / halfSize)) % ring;
  const offset = index % halfSize;
  const left = offset ? 1 + ((round + ring - offset) % ring) : 0;
  const right = 1 + ((round + offset) % ring);
  const swap = offset ? offset % 2 === 0 : round % 2 === 1;
  return swap !== rematch ? [right, left] : [left, right];
}

type Entrant = {
  id: string;
  games: number;
  uses: number[];
  lastSeat: number;
  meetings: Map<string, { count: number; lastSeat: number }>;
};

function duelSchedules(maxSize: number) {
  const slotsBySize = new Map<number, Map<number, string>>();
  for (let size = 2; size <= maxSize; size++) slotsBySize.set(size, new Map());
  let game = 0;
  function played(table: readonly string[]) {
    for (const [size, slots] of slotsBySize) {
      for (const [seat, slot] of duel(size, game).entries()) {
        const player = present(table[seat], 'duelist');
        if (slots.has(slot) && slots.get(slot) !== player) {
          slotsBySize.delete(size);
          break;
        }
        slots.set(slot, player);
      }
    }
    game++;
  }
  function next(active: Entrant[]) {
    const slots = slotsBySize.get(active.length);
    if (!slots) return;
    for (const [slot, player] of slots) if (active[slot]?.id !== player) return;
    return duel(active.length, game).map(
      (i) => present(active[i], 'entrant').id
    );
  }
  return { next, played };
}

function tableOrders(roster: Entrant[], seats: number) {
  let orders: Entrant[][] = [[]];
  for (let seat = 0; seat < seats; seat++) {
    orders = orders.flatMap((order) =>
      roster
        .filter((player) => !order.includes(player))
        .map((player) => [...order, player])
    );
  }
  return orders;
}

function priorMeetings(table: Entrant[]) {
  let meetings = 0;
  for (const player of table) {
    for (const other of table) {
      if (other === player) break;
      meetings += player.meetings.get(other.id)?.count ?? 0;
    }
  }
  return meetings;
}

function repeatsDuelSeats(table: Entrant[]) {
  if (table.length !== 2) return false;
  const first = present(table[0], 'first player');
  const second = present(table[1], 'second player');
  return first.meetings.get(second.id)?.lastSeat === 0;
}

function nextTable(orders: Entrant[][]) {
  let best: Entrant[] = [];
  let bestGames = Infinity;
  let bestUses = Infinity;
  let bestMeetings = Infinity;
  let bestRepeats = Infinity;
  for (const table of orders) {
    if (repeatsDuelSeats(table)) continue;
    const games = table.reduce((sum, player) => sum + player.games, 0);
    if (games > bestGames) continue;
    const uses = table.reduce(
      (sum, player, seat) => sum + (player.uses[seat] ?? 0),
      0
    );
    if (games === bestGames && uses > bestUses) continue;
    const meetings = priorMeetings(table);
    const repeats = table.reduce(
      (sum, player, seat) => sum + Number(player.lastSeat === seat),
      0
    );
    if (
      (games - bestGames ||
        uses - bestUses ||
        meetings - bestMeetings ||
        repeats - bestRepeats) >= 0
    )
      continue;
    best = table;
    bestGames = games;
    bestUses = uses;
    bestMeetings = meetings;
    bestRepeats = repeats;
  }
  return best.map((player) => player.id);
}

export function createArenaRotation(players: readonly string[], seats: number) {
  if (
    ![2, 3, 4].includes(seats) ||
    players.length < seats ||
    players.length > 8 ||
    players.includes('') ||
    new Set(players).size !== players.length
  )
    return { next: (): string[] => [], played: () => undefined };

  const roster: Entrant[] = players.map((id) => ({
    id,
    games: 0,
    uses: [],
    lastSeat: -1,
    meetings: new Map(),
  }));
  const orders = tableOrders(roster, seats);
  const schedules = seats === 2 ? duelSchedules(roster.length) : undefined;
  function next(excluded: readonly string[] = []) {
    if (schedules) {
      const active = roster.filter((p) => !excluded.includes(p.id));
      if (active.length < 2) return [];
      const scheduled = schedules.next(active);
      if (scheduled) return scheduled;
    }
    if (!excluded.length) return nextTable(orders);
    return nextTable(
      orders.filter((table) => table.every((p) => !excluded.includes(p.id)))
    );
  }

  function played(ordered: readonly string[]) {
    schedules?.played(ordered);
    for (const [seat, id] of ordered.entries()) {
      const player = present(
        roster.find((p) => p.id === id),
        'entrant'
      );
      player.games++;
      player.lastSeat = seat;
      player.uses[seat] = (player.uses[seat] ?? 0) + 1;
      for (const other of ordered)
        if (other !== id)
          player.meetings.set(other, {
            count: (player.meetings.get(other)?.count ?? 0) + 1,
            lastSeat: seat,
          });
    }
  }
  return { next, played };
}
