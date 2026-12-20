import { present } from '@pkgs/assert-root-shared-ts/present';

function duel(size: number, game: number) {
  const cycle = (size * (size - 1)) / 2;
  const rematch = Math.floor(game / cycle) % 2 === 1;
  const index = game % cycle;
  if (size % 2) {
    const stride = 1 + Math.floor(index / size);
    const first = (2 * index * stride) % size;
    const second = (first + stride) % size;
    return rematch ? [second, first] : [first, second];
  }

  const ring = size - 1;
  const firstRound = rematch ? ring - 1 : 0;
  const round = (firstRound + Math.floor(index / (size / 2))) % ring;
  const offset = index % (size / 2);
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

function matchesOpening(active: Entrant[], openingDuels: string[][]) {
  return openingDuels.every((table, index) =>
    duel(active.length, index).every((i, seat) => active[i]?.id === table[seat])
  );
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
    return { next: (): string[] => [], played: () => {} };

  const roster: Entrant[] = players.map((id) => ({
    id,
    games: 0,
    uses: [],
    lastSeat: -1,
    meetings: new Map(),
  }));
  const orders = tableOrders(roster, seats);
  const openingDuels: string[][] = [];
  const gamesUntilEveryonePlays = Math.ceil(roster.length / seats);
  let game = 0;
  function next(withdrawn: readonly string[] = []) {
    if (seats === 2) {
      const active = withdrawn.length
        ? roster.filter((p) => !withdrawn.includes(p.id))
        : roster;
      if (active.length < 2) return [];
      if (!withdrawn.length || matchesOpening(active, openingDuels))
        return duel(active.length, game).map(
          (i) => present(active[i], 'entrant').id
        );
    }
    if (!withdrawn.length) return nextTable(orders);
    return nextTable(
      orders.filter((table) => table.every((p) => !withdrawn.includes(p.id)))
    );
  }

  function played(ordered: readonly string[]) {
    if (seats === 2 && game < gamesUntilEveryonePlays)
      openingDuels.push([...ordered]);
    game++;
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
