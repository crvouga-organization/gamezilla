import type { GameHistoryRecord } from './use-game-records';

export function historyPublicLog(
  record: Pick<GameHistoryRecord, 'matched' | 'moves' | 'actions' | 'position'>
) {
  const { moves, actions } = record;
  if (!record.matched || actions !== undefined) return { moves, actions };
  if (moves.at(-1)?.after !== record.position) return null;
  const publicMoves: string[] = [];
  for (const move of moves) {
    if (!move.action) return null;
    publicMoves.push(move.action);
  }
  return { moves, actions: publicMoves };
}
