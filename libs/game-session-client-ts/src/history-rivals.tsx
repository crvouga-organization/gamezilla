import { t } from '@lingui/core/macro';
import type { GameHistoryRow } from './game-history-screen-view';
import { type Choice, countResult, sortedChoices } from './history-explorer';

function opponents(row: GameHistoryRow) {
  return new Set(
    row.players.flatMap((p) =>
      p.person && !p.local && !p.bot ? [p.person] : []
    )
  );
}

export function hasRivals(rows: readonly GameHistoryRow[]) {
  return rows.some(
    (row) =>
      row.outcome &&
      row.outcome !== 'team' &&
      row.outcome !== 'cancelled' &&
      opponents(row).size > 0
  );
}

export function rivalGroups(
  rows: readonly GameHistoryRow[],
  names: ReadonlyMap<string, string> | undefined
) {
  const totals = new Map<string, Choice>();
  const games = new Map<string, GameHistoryRow[]>();
  for (const row of rows) {
    if (!row.outcome || row.outcome === 'team' || row.outcome === 'cancelled')
      continue;
    for (const person of opponents(row)) {
      countResult(totals, person, row.outcome);
      const played = games.get(person) ?? [];
      played.push(row);
      games.set(person, played);
    }
  }

  return { games, choices: playerChoices(totals, names) };
}

function playerChoices(
  totals: Map<string, Choice>,
  names: ReadonlyMap<string, string> | undefined
) {
  const seen = new Map<string, number>();
  const groups = new Map<string, Choice>();
  for (const [key, stats] of totals) {
    const name = names?.get(key)?.trim() || t`Player`;
    const index = (seen.get(name) ?? 0) + 1;
    seen.set(name, index);
    groups.set(key, {
      ...stats,
      key,
      label: index === 1 ? name : t`${name} (${index})`,
    });
  }
  return sortedChoices(groups);
}
