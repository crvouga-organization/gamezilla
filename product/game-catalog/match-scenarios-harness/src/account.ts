import type { MatchRoomGame } from '@product/game-matchmaking-shared/match-room';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';

export type Ending = { readonly outcome: string; readonly reason: string };

export type Account = {
  readonly id: string;
  readonly choice: string;
  readonly seats: readonly string[];
  readonly position: string;
  readonly history: string;
  readonly version: number;
  readonly underWay: boolean;
  readonly ready: readonly string[] | null;
  readonly mover: string;
  readonly sinceMs: number;
  readonly leftMs: readonly number[];
  readonly drawBy: readonly string[];
  readonly standIns: readonly string[];
  readonly turnDueMs: number | null;
  readonly ending: Ending | null;
  readonly rematchBy: readonly string[];
  readonly rematchOf: string | null;
};

export type Aspect =
  | 'people'
  | 'ending'
  | 'board'
  | 'moves'
  | 'turn'
  | 'clock'
  | 'stand-ins'
  | 'time for the turn'
  | 'setups'
  | 'draw offer'
  | 'rematch offer';

const ASPECTS: Readonly<Record<Aspect, (account: Account) => unknown>> = {
  people: ({ id, choice, seats, rematchOf }) => [id, choice, seats, rematchOf],
  ending: ({ ending }) => ending,
  board: ({ position, history }) => [position, history],
  moves: ({ version, ending }) => (ending === null ? version : null),
  turn: ({ mover }) => mover,
  clock: ({ leftMs, sinceMs, ending }) => {
    if (leftMs.length === 0 || ending?.outcome === 'aborted') return null;
    return ending === null ? [leftMs, sinceMs] : [leftMs];
  },
  'stand-ins': ({ standIns }) => standIns,
  'time for the turn': ({ turnDueMs, ending }) =>
    ending === null ? turnDueMs : null,
  setups: ({ ready }) => ready,
  'draw offer': ({ drawBy }) => drawBy,
  'rematch offer': ({ rematchBy }) => rematchBy,
};

const ORDER: readonly Aspect[] = [
  'people',
  'ending',
  'board',
  'moves',
  'turn',
  'clock',
  'stand-ins',
  'time for the turn',
  'setups',
  'draw offer',
  'rematch offer',
];

function agreedBy(
  first: string | null | undefined,
  votes: string | null | undefined
): readonly string[] {
  if (!first) return [];
  const listed: unknown = votes ? JSON.parse(votes) : [];
  return Array.isArray(listed) && listed.length > 0
    ? listed.map(String)
    : [first];
}

function peopleOn(sides: string, seats: readonly string[]): readonly string[] {
  const named = sides.split(',');
  return seats.filter((_, seat) => named.includes(GAME_SIDES[seat] ?? ''));
}

function turnDueIn(game: MatchRoomGame): number | null {
  return game.turn_due_revision === game.revision
    ? (game.turn_due_ms ?? null)
    : null;
}

function endedFor({ outcome, winners }: MatchRoomGame): string {
  return outcome === 'draw' && winners ? winners : outcome;
}

export function accountOf(game: MatchRoomGame): Account {
  const seats = [
    game.white_id,
    game.black_id,
    game.red_id,
    game.blue_id,
  ].filter((id): id is string => typeof id === 'string' && id !== '');
  const leftMs = [game.white_ms, game.black_ms, game.red_ms, game.blue_ms]
    .slice(0, seats.length)
    .filter((ms): ms is number => typeof ms === 'number');
  return {
    id: game.id,
    choice: game.time_control ?? '',
    seats,
    position: game.fen,
    history: game.pgn,
    version: game.revision,
    underWay:
      game.execution === undefined
        ? game.revision >= seats.length
        : game.execution.started,
    ready:
      typeof game.setup_ready === 'string'
        ? peopleOn(game.setup_ready, seats)
        : null,
    mover: game.turn,
    sinceMs: game.clock_at_ms ?? 0,
    leftMs,
    drawBy: agreedBy(game.draw_offer_by, game.draw_votes),
    standIns: peopleOn(game.stand_ins ?? '', seats),
    turnDueMs: turnDueIn(game),
    ending:
      game.outcome === 'ongoing'
        ? null
        : { outcome: endedFor(game), reason: game.reason ?? '' },
    rematchBy: agreedBy(game.rematch_offer_by, game.rematch_votes),
    rematchOf: game.rematch_of ?? null,
  };
}

export function differencesBetween(
  left: Account,
  right: Account
): readonly Aspect[] {
  return ORDER.filter(
    (aspect) =>
      JSON.stringify(ASPECTS[aspect](left)) !==
      JSON.stringify(ASPECTS[aspect](right))
  );
}

export function sameAccount(left: Account, right: Account): boolean {
  return differencesBetween(left, right).length === 0;
}

export function setupPending({ ready, seats }: Account): boolean {
  return ready !== null && ready.length < seats.length;
}

export function winnersOf({ seats, ending }: Account): readonly string[] {
  return peopleOn(ending?.outcome ?? '', seats);
}

export function stayedIn({ seats, standIns }: Account): readonly string[] {
  return seats.filter((seat) => !standIns.includes(seat));
}

export function isPlayedBy(account: Account, person: string): boolean {
  return account.ending === null && stayedIn(account).includes(person);
}
