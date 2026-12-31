import { moveFromChessJs } from '@product/chess-board-core-shared/chess-js-move';
import { Chess } from 'chess.js';

export function readNotation(fen: string, text: string) {
  const moves = new Chess(fen).moves({ verbose: true });
  const san = text.replaceAll('0', 'O');
  const matches = (name: string) =>
    name === san || name.replace(/[+#]$/, '') === san;
  const move = moves.find(
    (candidate) => matches(candidate.san) || candidate.lan === text
  );
  if (move) return moveFromChessJs(move);
  const choices = moves.filter((candidate) =>
    matches(
      candidate.san.replace(/^([KQRBN])[a-h1-8]{1,2}(?=x?[a-h][1-8])/, '$1')
    )
  );
  return choices.length > 1
    ? choices.map((candidate) => candidate.san).join(', ')
    : null;
}
