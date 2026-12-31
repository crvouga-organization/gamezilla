import { moveFromChessJs } from '@product/chess-board-core-shared/chess-js-move';
import { chess960Setup } from '@product/chess-board-core-shared/chess960-setup';
import type { MoveInput } from '@product/chess-board-core-shared/game';
import { boardOf } from '@product/chess-board-core-shared/position';

export function readNotation(
  fen: string,
  text: string
): MoveInput | string | null {
  const moves = boardOf(fen).moves({ verbose: true });
  const san = text.replaceAll('0', 'O');
  const matches = (name: string) =>
    name === san || name.replace(/[+#]$/, '') === san;
  const move = moves.find(
    (candidate) => matches(candidate.san) || candidate.lan === text
  );
  if (move) return moveFromChessJs(move);
  const castle = chess960Setup(fen)?.castles.find(
    ({ san: name, uci }) => matches(name) || uci === text
  );
  if (castle) return { from: castle.king, to: castle.rook };
  const choices = moves.filter((candidate) =>
    matches(
      candidate.san.replace(/^([KQRBN])[a-h1-8]{1,2}(?=x?[a-h][1-8])/, '$1')
    )
  );
  return choices.length > 1
    ? choices.map((candidate) => candidate.san).join(', ')
    : null;
}
