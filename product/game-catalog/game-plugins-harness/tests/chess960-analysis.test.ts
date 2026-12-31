import { expect, test } from 'bun:test';
import { CHESS_PLAYABLE } from '@product/chess-root-harness/chess-playable';
import {
  type AnalysisSource,
  createAnalysisLine,
} from '@product/game-session-client/companion-analysis';
import { flush } from 'solid-js';
import { present } from './present-value';

const { rules } = CHESS_PLAYABLE.shared.turnGame;
const configuration = present(rules.configuration, 'chess rules choice');
const STARTS = 200;

function castlesAtOnce(before: string): string | undefined {
  return rules
    .legal(before)
    .find((action) =>
      rules.play(before, action, '', [])?.label.startsWith('O-O')
    );
}

function castlingGame() {
  for (let start = 0; start < STARTS; start++) {
    const before = present(
      configuration.apply(rules.initial(), 'chess960', String(start)),
      'a Chess960 start'
    );
    const castle = castlesAtOnce(before);
    if (castle !== undefined) return { before, castle };
  }
  throw new Error('No start castles on move 1');
}

test('a finished Chess960 game can be analyzed from its own start, castling included', () => {
  const { before, castle } = castlingGame();
  const first = present(rules.play(before, castle, '', []), 'castling');
  const reply = present(rules.legal(first.position)[0], 'a reply');
  const second = present(
    rules.play(first.position, reply, first.history, [castle]),
    'the reply'
  );
  const source: AnalysisSource = {
    rules,
    moves: rules.moves(second.position, second.history, [castle, reply]),
    viewer: null,
    suggest: () => null,
    game: {
      Board: () => null,
      canFlip: false,
      sideLabel: (side) => side,
      endingDescription: (reason) => reason,
    },
  };

  const opening = present(
    createAnalysisLine(source, 0, () => null),
    'the first move'
  );
  expect(opening.initialSide).toBe('white');
  expect(opening.position()).toBe(before);
  expect(opening.play(castle)).toBe(true);
  flush();
  expect(opening.position()).toBe(first.position);

  const answer = present(
    createAnalysisLine(source, 1, () => null),
    'the reply'
  );
  expect(answer.initialSide).toBe('black');
  expect(answer.play(reply)).toBe(true);
  flush();
  expect(answer.position()).toBe(second.position);
});
