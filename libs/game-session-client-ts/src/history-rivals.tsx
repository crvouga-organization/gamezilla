import { t } from '@lingui/core/macro';
import type { GameHistoryRow } from './game-history-screen-view';
import { type Choice, countResult, sortedChoices } from './history-explorer';

function rival(player: GameHistoryRow['players'][number]) {
  return player.person && !player.local && !player.bot;
}

function personal(outcome: GameHistoryRow['outcome']) {
  return outcome === 'won' || outcome === 'lost' || outcome === 'draw';
}

export function hasRivals(rows: readonly GameHistoryRow[]) {
  return rows.some((row) => personal(row.outcome) && row.players.some(rival));
}

export function rivalGroups(
  rows: readonly GameHistoryRow[],
  names: ReadonlyMap<string, string> | undefined
) {
  const totals = new Map<string, Choice>();
  const games = new Map<string, GameHistoryRow[]>();
  for (const row of rows) {
    if (!personal(row.outcome)) continue;
    const opponents = new Set(row.players.filter(rival).map((p) => p.person));
    for (const person of opponents) {
      countResult(totals, person, row.outcome);
      const played = games.get(person) ?? [];
      played.push(row);
      games.set(person, played);
    }
  }

  const seen = new Map<string, number>();
  for (const [key, stats] of totals) {
    const trimmed = names?.get(key)?.trim();
    const name = trimmed && trimmed.length > 0 ? trimmed : t`Player`;
    const index = (seen.get(name) ?? 0) + 1;
    seen.set(name, index);
    stats.key = key;
    stats.label = index === 1 ? name : t`${name} (${index})`;
  }
  return { games, choices: sortedChoices(totals) };
}
