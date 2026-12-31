// @io-wall-ok filesystem process

import { createReadStream } from 'node:fs';
import { finished } from '@product/chess-companion-shared/slices';
import {
  CHESS_AGREEMENT_MODEL,
  evaluateChessMoves,
} from '@product/chess-fair-play-shared/chess-engine-agreement';
import {
  agreementAcross,
  type EngineAgreement,
  engineAgreement,
} from '@product/game-analysis-shared/engine-agreement';
import { replay } from './computer-games';
import { type PgnGame, pgnGames, sanOf } from './pgn-sample';

const [file, player] = process.argv.slice(2);
if (file === undefined || player === undefined)
  throw new Error('Usage: score-agreement.ts <games.pgn> <player>');

function scoreOf({ moves, tags }: PgnGame): EngineAgreement | null {
  const side = tags.get('White') === player ? 'white' : 'black';
  if (side === 'black' && tags.get('Black') !== player) return null;
  const rating = Number(tags.get(side === 'white' ? 'WhiteElo' : 'BlackElo'));
  if (!(rating > 0)) return null;
  return engineAgreement(
    finished(evaluateChessMoves(replay(sanOf(moves)))),
    { side, rating },
    CHESS_AGREEMENT_MODEL
  );
}

const scores: EngineAgreement[] = [];
for await (const game of pgnGames(createReadStream(file))) {
  const score = scoreOf(game);
  if (score === null) continue;
  scores.push(score);
  process.stdout.write(`${JSON.stringify(score)}\n`);
}
process.stdout.write(
  `${JSON.stringify({ games: scores.length, together: agreementAcross(scores) })}\n`
);
