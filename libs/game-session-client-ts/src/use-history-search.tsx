import { t } from '@lingui/core/macro';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { createMemo } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { historyMoveIndex, type historyNotation } from './history-notation';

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
  return { period, matchingPlayers, playerOnly, text, original };
}

function localDayIndex() {
  const days = new WeakMap<GameHistoryRow, string>();
  const formatter = dateTimeFormat('en', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return (row: GameHistoryRow) => {
    if (!row.endedAt) return '';
    const known = days.get(row);
    if (known !== undefined) return known;
    const date = new Date(row.endedAt);
    if (!Number.isFinite(date.getTime())) return '';
    const parts = formatter.formatToParts(date);
    const part = (type: string) =>
      parts.find((item) => item.type === type)?.value;
    const day = [part('year'), part('month'), part('day')].join('-');
    days.set(row, day);
    return day;
  };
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
  return {
    length: match[0].length,
    matches: (day: string) =>
      valid && day >= start && day.slice(0, end.length) <= end,
  };
}

export function useHistorySearch(
  history: () => GameHistoryScreenViewProps,
  query: () => string,
  type?: { active: () => boolean; accepts: (row: GameHistoryRow) => boolean }
) {
  const term = createMemo(() =>
    query().trim().replace(/\s+/g, ' ').normalize('NFC')
  );
  const moves = historyMoveIndex();
  const localDay = localDayIndex();
  const index = createMemo(() =>
    history().records.map((record) =>
      searchablePlayers(record, history().names)
    )
  );
  const matches = createMemo(() => {
    if (!term())
      return type?.active()
        ? history().records.filter(type.accepts)
        : history().records;
    const needle = searchCriteria(term());
    const { period } = needle;
    return history().records.flatMap((row, i) => {
      if (type && !type.accepts(row)) return [];
      if (period && !period.matches(localDay(row))) return [];
      const names = needle.matchingPlayers(row, index()[i] ?? []);
      if (!names) return [];
      if (needle.playerOnly || !needle.text) return [row];
      return matchRecord(row, needle, names, moves(row.notation, row.numbered));
    });
  });
  const totals = createMemo(() => {
    if (!term() && !type?.active()) return history().statistics;
    return countOutcomes(matches());
  });
  return { term, matches, totals };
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
