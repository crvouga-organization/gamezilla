import type { PortableGame } from '@platform/turn-game-shared/game-presentation';
import {
  chess960Fen,
  isChess960,
} from '@product/chess-rules-shared/chess960-position';
import { readReplayPgn } from './study-pgn';
import { START } from './study-position';

function resultOf(game: PortableGame) {
  if (game.result === 'aborted') return '*';
  if (game.result === 'draw') return '1/2-1/2';
  return game.winners.includes('white') ? '1-0' : '0-1';
}

function write(game: PortableGame) {
  const start = game.moves[0]?.before ?? game.position;
  const result = resultOf(game);
  const date =
    game.endedAt?.match(/^\d{4}-\d\d-\d\d/)?.[0]?.replaceAll('-', '.') ??
    '????.??.??';
  const tags = [
    '[Event "Chess"]',
    '[Site "?"]',
    '[Date "' + date + '"]',
    '[Round "?"]',
    '[White "?"]',
    '[Black "?"]',
    '[Result "' + result + '"]',
  ];
  if (isChess960(start)) tags.push('[Variant "Chess960"]');
  if (start !== START)
    tags.push('[SetUp "1"]', '[FEN "' + chess960Fen(start) + '"]');
  const rows: string[] = [];
  let line = '';
  function append(token: string) {
    if (line.length + token.length >= 79) {
      rows.push(line);
      line = '';
    }
    line += (line ? ' ' : '') + token;
  }
  for (const [index, move] of game.moves.entries()) {
    const fields = move.before.split(' ');
    if (fields[1] === 'w') append(fields[5] + '.');
    else if (index === 0) append(fields[5] + '...');
    append(move.label);
  }
  append(result);
  return [...tags, '', ...rows, line].join('\n');
}

function read(source: string): PortableGame | null {
  const game = readReplayPgn(source);
  if (!game) return null;
  const { position, moves, result } = game;
  const common = { position, moves, endedAt: null };
  if (result === '*') return { ...common, result: 'aborted', winners: [] };
  if (result === '1/2-1/2')
    return { ...common, result: 'draw', winners: ['white', 'black'] };
  return {
    ...common,
    result: 'won',
    winners: [result === '1-0' ? 'white' : 'black'],
  };
}
export const historyPgn = { write, read };
