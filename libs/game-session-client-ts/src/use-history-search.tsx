import { t } from '@lingui/core/macro';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { createMemo } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import { historyMoveIndex, type historyNotation } from './history-notation';

function searchableText(
  record: GameHistoryRow,
  names?: ReadonlyMap<string, string>
): string {
  const players = record.players.map((player) => {
    if (player.person !== '')
      return names?.get(player.person) ?? player.plainName;
    if (player.bot) return t`Bot`;
    return player.local ? t`Player on this device` : '';
  });
  return players.join(' ').normalize('NFC').toLowerCase();
}

function ratingRange(term: string) {
  const match = /^(\d{3,4})([+-])$/.exec(term);
  if (!match) return null;
  const threshold = Number(match[1]);
  return (row: GameHistoryRow) =>
    row.outcome !== null &&
    row.players.some((player) => {
      if (!player.rating) return false;
      const value = Number(player.rating.replace(/\?$/, ''));
      return match[2] === '+' ? value >= threshold : value <= threshold;
    });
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
  props: GameHistoryScreenViewProps,
  query: () => string,
  type?: { active: () => boolean; accepts: (row: GameHistoryRow) => boolean }
) {
  const term = createMemo(() =>
    query().trim().replace(/\s+/g, ' ').normalize('NFC')
  );
  const date = createMemo(() => dateFilter(term()));
  const remaining = createMemo(() =>
    term()
      .slice(date()?.length ?? 0)
      .trim()
  );
  const moves = historyMoveIndex();
  const localDay = localDayIndex();
  const index = createMemo(() =>
    props.records.map((record) => searchableText(record, props.names))
  );
  const matches = createMemo(() => {
    if (!term())
      return type?.active()
        ? props.records.filter(type.accepts)
        : props.records;
    const period = date();
    const playerOnly = remaining().startsWith('@');
    const text = remaining().replace(/^@/, '').toLowerCase();
    const needle = { text, original: remaining() };
    const filter = playerOnly
      ? (_row: GameHistoryRow, i: number) => index()[i]?.includes(text)
      : ratingRange(text);
    return props.records.flatMap((row, i) => {
      if (type && !type.accepts(row)) return [];
      if (period && !period.matches(localDay(row))) return [];
      if (!text) return [row];
      if (filter) return filter(row, i) ? [row] : [];
      return matchRecord(
        row,
        needle,
        index()[i] ?? '',
        moves(row.notation, row.numbered)
      );
    });
  });
  const totals = createMemo(() => {
    if (!term() && !type?.active()) return props.statistics;
    return countOutcomes(matches());
  });
  return { term, matches, totals };
}

function matchRecord(
  row: GameHistoryRow,
  needle: { text: string; original: string },
  players: string,
  find: ReturnType<typeof historyNotation> | undefined
): GameHistoryRow[] {
  const { text, original } = needle;
  const matchingPly = find?.(
    row.numbered && text.includes('.') ? original : text
  );
  if (matchingPly !== undefined) return [{ ...row, matchingPly }];
  const ending = row.label.normalize('NFC').toLowerCase();
  return players.includes(text) ||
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
