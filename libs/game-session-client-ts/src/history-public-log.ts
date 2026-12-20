import type { GameHistoryRecord } from './use-game-records';

export function historyPublicLog(
  record: Pick<GameHistoryRecord, 'matched' | 'moves' | 'actions' | 'position'>
) {
  const { moves, actions } = record;
  if (moves.at(-1)?.after !== record.position) return [];
  if (!record.matched && actions?.length !== moves.length) return [];
  for (const [index, move] of moves.entries()) {
    if (!move.action || (actions && actions[index] !== move.action)) return [];
    if (index > 0 && move.before !== moves[index - 1]?.after) return [];
  }
  return moves;
}

export function playedThrough(moves: GameHistoryRecord['moves'], ply: number) {
  return Number.isInteger(ply) && ply > 0 && ply <= moves.length
    ? moves.slice(0, ply)
    : [];
}
