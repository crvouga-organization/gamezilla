import { t } from '@lingui/core/macro';
import type { GameHistoryRow } from './game-history-screen-view';
import type { Choice } from './history-explorer';

export function hasForm(row: GameHistoryRow) {
  return (
    (row.outcome === 'won' ||
      row.outcome === 'lost' ||
      row.outcome === 'draw') &&
    row.endedAt !== null &&
    Number.isFinite(Date.parse(row.endedAt))
  );
}

function longest(rows: GameHistoryRow[], draws: boolean) {
  let start = 0;
  let length = 0;
  let best = 0;
  for (const [index, row] of rows.entries()) {
    if (row.outcome !== 'won' && !(draws && row.outcome === 'draw')) {
      start = index + 1;
      continue;
    }
    const size = index - start + 1;
    if (size > length) {
      length = size;
      best = start;
    }
  }
  return length >= 2 ? rows.slice(best, best + length) : [];
}

export function formGroups(rows: readonly GameHistoryRow[]) {
  const choices: Choice[] = [];
  const games = new Map<string, GameHistoryRow[]>();
  const results = rows.filter(hasForm);
  const add = (key: string, label: string, group: GameHistoryRow[]) => {
    if (!group.length) return;
    const summary = {
      key,
      label,
      count: group.length,
      won: 0,
      draw: 0,
      lost: 0,
    };
    for (const { outcome } of group) {
      if (outcome === 'won' || outcome === 'draw' || outcome === 'lost')
        summary[outcome]++;
    }
    games.set(key, group);
    choices.push(summary);
  };
  add('latest', t`Latest games`, results.slice(0, 10));
  add('previous', t`Previous games`, results.slice(10, 20));
  add('wins', t`Longest winning run`, longest(results, false));
  add('unbeaten', t`Longest unbeaten run`, longest(results, true));
  return { choices, games };
}
