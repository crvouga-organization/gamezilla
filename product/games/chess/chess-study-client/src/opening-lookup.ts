import { ecoAt } from '@product/chess-companion-shared/openings';
import { positionPartOf } from '@product/chess-rules-shared/fen';
import { legalMoves, loadChess } from '@product/chess-rules-shared/moves';
import {
  OPENING_EDITION,
  openingBucket,
} from '@product/chess-rules-shared/opening-position';

export type Reply = {
  san: string;
  uci: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  score: number;
};
export type Lookup = (fen: string) => Promise<Reply[] | null>;

export const SCORE_MINIMUM = 100;

export function namedOpeningMoves(position: string) {
  const board = loadChess(position);
  if (!board || board.isGameOver()) return [];
  return board
    .moves({ verbose: true })
    .flatMap(({ san, lan, after }) => {
      const opening = ecoAt(after);
      return opening ? [{ san, uci: lan, ...opening }] : [];
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, 'en') || a.san.localeCompare(b.san, 'en')
    );
}

export function openingScores(moves: readonly Reply[]): Reply[] {
  const points = (move: Reply) => move.wins + move.draws / 2;
  return moves
    .filter((move) => move.games >= SCORE_MINIMUM)
    .sort(
      (a, b) => points(b) * a.games - points(a) * b.games || b.games - a.games
    );
}

function count(n: unknown): n is number {
  return typeof n === 'number' && n >= 0 && Number.isSafeInteger(n);
}

function isRow(value: unknown): value is [string, number, number, number] {
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [uci, w, draws, b] = value;
  return typeof uci === 'string' && count(w) && count(draws) && count(b);
}

function reply(
  row: unknown,
  legal: ReadonlyMap<string, string>,
  white: boolean
): Reply | null {
  if (!isRow(row)) return null;
  const [uci, w, draws, b] = row;
  const san = legal.get(uci);
  const games = w + draws + b;
  if (!san || !Number.isSafeInteger(games)) return null;
  if (games === 0) return null;
  const [wins, losses] = white ? [w, b] : [b, w];
  const score = Math.round(100 * ((wins + draws / 2) / games));
  return { uci, san, games, wins, draws, losses, score };
}

function replies(data: unknown, fen: string) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const key = positionPartOf(fen);
  if (!Object.hasOwn(data, key)) return [];
  const rows: unknown = Reflect.get(data, key);
  if (!Array.isArray(rows) || !rows.length) return null;
  const legal = new Map(legalMoves(fen).map((move) => [move.uci, move.san]));
  const result: Reply[] = [];
  const white = key.includes(' w ');
  for (const row of rows) {
    const move = reply(row, legal, white);
    if (!move) return null;
    legal.delete(move.uci);
    result.push(move);
  }
  return result.sort((a, b) => b.games - a.games);
}

type ReadAsset = (path: string, init: RequestInit) => Promise<Response>;

export function openingLookup(read: ReadAsset): Lookup {
  const files = new Map<number, Promise<unknown>>();
  async function file(id: number) {
    const response = await read(
      `/assets/chess-book-${id}-${OPENING_EDITION}.json`,
      { cache: 'force-cache', credentials: 'omit' }
    );
    return response.ok ? response.json() : null;
  }
  return async (fen) => {
    const id = openingBucket(fen);
    const request = files.get(id) ?? file(id);
    files.set(id, request);
    const moves = await request
      .then((data) => replies(data, fen))
      .catch(() => null);
    if (moves === null && files.get(id) === request) files.delete(id);
    return moves;
  };
}
