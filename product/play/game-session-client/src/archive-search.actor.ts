import { actorEntry } from '@platform/actor-shared/actor';
import { archiveContract, type Lookup } from './archive-search';
import type { GameHistoryRow } from './game-history-screen-view';
import {
  byType,
  countOutcomes,
  localDayIndex,
  matchPly,
  parseHistorySearch,
} from './history-filter';
import { historyMoveIndex } from './history-notation';

function searchArchive(names: ReadonlyMap<string, string>) {
  const day = localDayIndex();
  const moves = historyMoveIndex();
  const cached = new WeakMap<GameHistoryRow, string[]>();
  function players(row: GameHistoryRow, query: Lookup) {
    let plain = cached.get(row);
    if (!plain) {
      plain = row.players.map((p) =>
        p.plainName.normalize('NFC').toLowerCase()
      );
      cached.set(row, plain);
    }
    return row.players.map((p, i) => {
      if (p.person) return names.get(p.person) ?? plain?.[i] ?? '';
      if (p.bot) return plain?.[i] || query.bot;
      return p.local ? query.local : '';
    });
  }
  return (rows: readonly GameHistoryRow[], query: Lookup) => {
    const needle = parseHistorySearch(query.term);
    const matches: GameHistoryRow[] = [];
    const pairs: number[] = [];
    for (const [i, row] of rows.entries()) {
      if (query.type !== 'all' && !byType[query.type](row)) continue;
      if (needle.period && !needle.period.matches(day(row))) continue;
      const ply = matchPly(row, needle, players(row, query), moves);
      if (ply === null) continue;
      pairs.push(i, ply);
      matches.push(row);
    }
    return { pairs: Uint32Array.from(pairs), totals: countOutcomes(matches) };
  };
}

export default actorEntry({
  ...archiveContract,
  create() {
    const names = new Map<string, string>();
    const find = searchArchive(names);
    const games = new Map<number, GameHistoryRow>();
    let rows: GameHistoryRow[] = [];
    return (input) => {
      switch (input.kind) {
        case 'find':
          return find(rows, input);
        case 'add':
          for (const { token, row } of input.games) games.set(token, row);
          break;
        case 'names':
          for (const [id, name] of input.changes) {
            if (name === null) names.delete(id);
            else names.set(id, name.normalize('NFC').toLowerCase());
          }
          break;
        case 'order': {
          const keep = new Set(input.tokens);
          for (const token of games.keys())
            if (!keep.has(token)) games.delete(token);
          rows = Array.from(input.tokens, (token) => {
            const row = games.get(token);
            if (!row) throw new Error('Missing archive entry');
            return row;
          });
          break;
        }
      }
      return null;
    };
  },
  transferOutput: (result) =>
    result?.pairs.buffer instanceof ArrayBuffer ? [result.pairs.buffer] : [],
});
