// @io-wall-ok locale
import {
  RATING_MAX,
  RATING_MIN,
} from '@product/game-matchmaking-shared/multiplayer-rating';
import type { GameHistoryRow } from './game-history-screen-view';
import type { historyMoveIndex } from './history-notation';
export function validDelta(value: number | null | undefined): value is number {
  return (
    value != null &&
    Number.isSafeInteger(value) &&
    Math.abs(value) <= RATING_MAX - RATING_MIN
  );
}

export const byType = {
  rated: (row: GameHistoryRow) =>
    row.matched === true &&
    validDelta(row.ratingChange) &&
    row.outcome !== 'cancelled',
  human: (row: GameHistoryRow) =>
    row.players.length > 0 && row.players.every((player) => !player.bot),
  bots: (row: GameHistoryRow) => row.players.some((player) => player.bot),
  local: (row: GameHistoryRow) => row.players.some((player) => player.local),
  takeback: (row: GameHistoryRow) => row.rewound === true,
};

export type GameType = keyof typeof byType | 'all';

function ratingRange(term: string) {
  const match = /^(\d{3,4})(?:([+-])|\.\.(\d{3,4}))(?: |$)/.exec(term);
  if (!match) return null;
  const low = match[2] === '-' ? 0 : Number(match[1]);
  const high = match[2] === '+' ? Infinity : Number(match[3] ?? match[1]);
  return {
    length: match[0].length,
    accepts: (rating: string | null | undefined) => {
      if (!rating) return false;
      const value = Number(rating.replace(/\?$/, ''));
      return low <= value && value <= high;
    },
  };
}

function incompleteDateToken(token: string) {
  return (
    /^\d{4}-/.test(token) &&
    dateFilter(token) === null &&
    ratingRange(token) === null
  );
}

function incompleteRatingToken(token: string) {
  if (/^\d{1,4}$/.test(token)) return true;
  if (/^\d{1,2}[-+]$/.test(token)) return true;
  const range = /^(\d{1,4})\.\.(\d*)$/.exec(token);
  return (
    range !== null &&
    ((range[1]?.length ?? 0) < 3 || (range[2]?.length ?? 0) < 3)
  );
}

export function parseHistorySearch(raw: string) {
  const term = raw.trim().replace(/\s+/g, ' ').normalize('NFC');
  const period = dateFilter(term);
  const query = term.slice(period?.length ?? 0);
  const range = ratingRange(query);
  const incomplete =
    incompleteDateToken(term.split(' ')[0] ?? '') ||
    (!range && incompleteRatingToken(query));
  const original = query.slice(range?.length ?? 0);
  const playerOnly = original.startsWith('@');
  const text = original.replace(/^@/, '').toLowerCase();
  const opponents = (row: GameHistoryRow, names: readonly string[]) => {
    if (!range) return names;
    if (row.outcome === null) return [];
    return names.filter((_, i) => range.accepts(row.players[i]?.rating));
  };
  function matchingPlayers(row: GameHistoryRow, names: readonly string[]) {
    const players = opponents(row, names);
    if (range && !players.length) return null;
    if (playerOnly && !players.some((name) => name.includes(text))) return null;
    return players;
  }
  return {
    period,
    matchingPlayers,
    playerOnly,
    text,
    original,
    term,
    incomplete,
    range,
  };
}

export function localDayIndex() {
  const days = new WeakMap<GameHistoryRow, number>();
  return (row: GameHistoryRow) => {
    const known = days.get(row);
    if (known !== undefined) return known;
    if (!row.endedAt) return Number.NaN;
    const date = new Date(row.endedAt);
    const day =
      date.getFullYear() * 10_000 +
      (date.getMonth() + 1) * 100 +
      date.getDate();
    days.set(row, day);
    return day;
  };
}

function dayBound(value: string, monthBoundary: '01' | '31') {
  const digits = value.replaceAll('-', '');
  return Number(value.length === 7 ? digits + monthBoundary : digits);
}

function dateFilter(query: string) {
  const match =
    /^(\d{4}-\d{2}(?:-\d{2})?)(?:\.\.(\d{4}-\d{2}(?:-\d{2})?))?(?: |$)/.exec(
      query
    );
  if (!match?.[1]) return null;
  const start = match[1];
  const end = match[2] ?? start;
  const valid = [start, end].every((value) => {
    const iso = value.length === 7 ? value + '-01' : value;
    const date = new Date(iso);
    return (
      Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso)
    );
  });
  const first = dayBound(start, '01');
  const last = dayBound(end, '31');
  return {
    length: match[0].length,
    matches: (day: number) => valid && day >= first && day <= last,
  };
}

export function countOutcomes(rows: readonly GameHistoryRow[]) {
  const result = { wins: 0, losses: 0, draws: 0 };
  for (const row of rows) {
    if (row.outcome === 'won') result.wins++;
    if (row.outcome === 'lost') result.losses++;
    if (row.outcome === 'draw') result.draws++;
  }
  return result;
}

export function matchPly(
  row: GameHistoryRow,
  needle: ReturnType<typeof parseHistorySearch>,
  players: readonly string[],
  moves: ReturnType<typeof historyMoveIndex>
): number | null {
  const names = needle.matchingPlayers(row, players);
  if (!names) return null;
  const { text, original } = needle;
  if (needle.playerOnly || !text) return 0;
  const matchingPly = moves(
    row.notation,
    row.numbered
  )?.(row.numbered && text.includes('.') ? original : text);
  if (matchingPly !== undefined) return matchingPly;
  return fieldsMatch(row, text, names) ? 0 : null;
}

function fieldsMatch(
  row: GameHistoryRow,
  text: string,
  names: readonly string[]
) {
  const ending = row.label.normalize('NFC').toLowerCase();
  return (
    names.some((name) => name.includes(text)) ||
    row.clock?.normalize('NFC').toLowerCase() === text ||
    row.variant?.normalize('NFC').toLowerCase().includes(text) ||
    ending.includes(text)
  );
}
