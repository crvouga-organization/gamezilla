import { Chess } from 'chess.js';

export function afterPreparedMove(
  fen: string,
  from: string,
  to: string,
  promotion?: string
) {
  const chess = new Chess(fen);
  chess.move({ from, to, ...(promotion === undefined ? {} : { promotion }) });
  return chess.fen();
}
