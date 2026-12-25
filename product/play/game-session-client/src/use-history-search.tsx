// @io-wall-ok locale
import { t } from '@lingui/core/macro';
import { createMemo } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { historyMoveIndex, type historyNotation } from './history-notation';
import { useHistoryIndex } from './use-history-index';

function searchablePlayers(
  record: GameHistoryRow,
  names?: ReadonlyMap<string, string>
) {
  const players = record.players.map((player) => {
    if (player.person !== '')
      return names?.get(player.person) ?? player.plainName;
    if (player.bot) return t`Bot`;
    return player.local ? t`Player on this device` : '';
  });
  return players.map((name) => name.normalize('NFC').toLowerCase());
}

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

function searchCriteria(term: string) {
  const period = dateFilter(term);
  const query = term.slice(period?.length ?? 0);
  const range = ratingRange(query);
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
    dateOnly: !range && !original,
  };
}

function localDayIndex() {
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

export function useHistorySearch(
  props: GameHistoryScreenViewProps,
  query: () => string,
  type?: { active: () => boolean; accepts: (row: GameHistoryRow) => boolean }
) {
  const term = createMemo(() =>
    query().trim().replace(/\s+/g, ' ').normalize('NFC')
  );
  const criteria = createMemo(() => searchCriteria(term()));
  const prepared = useHistoryIndex(
    () => props.records,
    () => {
      const { playerOnly, text } = criteria();
      if (!text || playerOnly) return 'skip';
      return text.includes('.') ? 'plain' : 'all';
    }
  );
  const moves = historyMoveIndex(prepared.cache);
  const localDay = localDayIndex();
  const index = createMemo(
    () => {
      const names = props.names;
      return props.records.map((record) => searchablePlayers(record, names));
    },
    { lazy: true }
  );
  const matches = createMemo(() => {
    if (!term())
      return type?.active()
        ? props.records.filter(type.accepts)
        : props.records;
    if (!prepared.ready()) return [];
    const needle = criteria();
    const { period } = needle;
    if (period && needle.dateOnly)
      return props.records.filter(
        (row) => (!type || type.accepts(row)) && period.matches(localDay(row))
      );
    const players = index();
    return props.records.flatMap((row, i) => {
      if (type && !type.accepts(row)) return [];
      if (period && !period.matches(localDay(row))) return [];
      const names = needle.matchingPlayers(row, players[i] ?? []);
      if (!names) return [];
      if (needle.playerOnly || !needle.text) return [row];
      return matchRecord(row, needle, names, moves(row.notation, row.numbered));
    });
  });
  const totals = createMemo(() => {
    if (!term() && !type?.active()) return props.statistics;
    return countOutcomes(matches());
  });
  return { term, matches, totals, ready: prepared.ready };
}

function matchRecord(
  row: GameHistoryRow,
  needle: { text: string; original: string },
  players: readonly string[],
  find: ReturnType<typeof historyNotation> | undefined
): GameHistoryRow[] {
  const { text, original } = needle;
  const matchingPly = find?.(
    row.numbered && text.includes('.') ? original : text
  );
  if (matchingPly !== undefined) return [{ ...row, matchingPly }];
  const ending = row.label.normalize('NFC').toLowerCase();
  return players.some((name) => name.includes(text)) ||
    row.clock?.normalize('NFC').toLowerCase() === text ||
    row.variant?.normalize('NFC').toLowerCase().includes(text) ||
    ending.includes(text)
    ? [row]
    : [];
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
