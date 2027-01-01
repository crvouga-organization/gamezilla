import { t } from '@lingui/core/macro';
import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { createMemo, createSignal, untrack } from 'solid-js';
import type {
  GameHistoryRow,
  GameHistoryScreenViewProps,
} from './game-history-screen-view';
import {
  countOutcomes,
  localDayIndex,
  matchPly,
  parseHistorySearch,
} from './history-filter';

export { countOutcomes, parseHistorySearch } from './history-filter';

import { historyMoveIndex } from './history-notation';
import { useArchiveSearch } from './use-archive-search';
import { useHistoryIndex } from './use-history-index';

function searchablePlayers(
  record: GameHistoryRow,
  names?: ReadonlyMap<string, string>
) {
  const players = record.players.map((player) => {
    if (player.person !== '')
      return names?.get(player.person) ?? player.plainName;
    if (player.bot) return player.plainName || t`Bot`;
    return player.local ? t`Player on this device` : '';
  });
  return players.map((name) => name.normalize('NFC').toLowerCase());
}

export function historySearchNeedsNames(
  query: ReturnType<typeof parseHistorySearch>,
  hasPlayerDimension = false
) {
  return hasPlayerDimension || query.text.length > 0;
}

const QUERY_SETTLE_MS = 300;

export type HistoryQuery = ReturnType<typeof useHistoryEffectiveQuery>;

export function useHistoryEffectiveQuery(query: () => string) {
  const timers = untrack(useOptionalTimers);
  const input = createMemo(() => parseHistorySearch(query()));
  if (!timers) return input;
  const initial = untrack(input);
  const [effective, apply] = createSignal(
    initial.incomplete ? parseHistorySearch('') : initial
  );
  createSteadyEffect(input, (candidate) => {
    if (!candidate.incomplete) {
      apply(candidate);
      return;
    }
    const timer = timers.setTimeout(() => apply(candidate), QUERY_SETTLE_MS);
    return () => timers.clearTimeout(timer);
  });
  return effective;
}

function playerIndex(props: GameHistoryScreenViewProps) {
  return createMemo(
    () => {
      const names = props.names;
      return props.records.map((record) => searchablePlayers(record, names));
    },
    { lazy: true }
  );
}

function ratingMatches(
  row: GameHistoryRow,
  range: ReturnType<typeof parseHistorySearch>['range']
) {
  return (
    !range ||
    (row.outcome !== null && row.players.some((p) => range.accepts(p.rating)))
  );
}

function indexMode(query: HistoryQuery, enabled: () => boolean) {
  return () => {
    const { playerOnly, text } = query();
    if (enabled() || !text || playerOnly) return 'skip' as const;
    return text.includes('.') ? ('plain' as const) : ('all' as const);
  };
}

export function useHistorySearch(
  props: GameHistoryScreenViewProps,
  query: () => string,
  type?: { active: () => boolean; accepts: (row: GameHistoryRow) => boolean }
) {
  const criteria =
    untrack(() => props.effectiveQuery) ?? useHistoryEffectiveQuery(query);
  const term = () => criteria().term;
  const remote = useArchiveSearch(props, criteria, () =>
    type?.active() ? props.controls.gameType : 'all'
  );
  const prepared = useHistoryIndex(
    () => props.records,
    indexMode(criteria, remote.enabled)
  );
  const moves = historyMoveIndex(prepared.cache);
  const localDay = localDayIndex();
  const index = playerIndex(props);
  const matches = createMemo(() => {
    if (remote.enabled()) return remote.result()?.matches ?? [];
    if (!term())
      return type?.active()
        ? props.records.filter(type.accepts)
        : props.records;
    const needle = criteria();
    if (!prepared.ready()) return [];
    const { period } = needle;
    if (!needle.original)
      return props.records.filter((row) => {
        if (type && !type.accepts(row)) return false;
        if (period && !period.matches(localDay(row))) return false;
        return ratingMatches(row, needle.range);
      });
    const players = needle.text ? index() : undefined;
    return props.records.flatMap((row, i) => {
      if (type && !type.accepts(row)) return [];
      if (period && !period.matches(localDay(row))) return [];
      const ply = matchPly(
        row,
        needle,
        players?.[i] ?? row.players.map(() => ''),
        moves
      );
      if (ply === null) return [];
      return ply ? [{ ...row, matchingPly: ply }] : [row];
    });
  });
  const totals = createMemo(() => {
    if (!term() && !type?.active()) return props.statistics;
    return remote.result()?.totals ?? countOutcomes(matches());
  });
  return {
    term,
    matches,
    totals,
    ready: () =>
      remote.enabled() ? Boolean(remote.result()) : prepared.ready(),
  };
}
