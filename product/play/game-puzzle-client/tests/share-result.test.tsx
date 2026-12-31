import { expect, test } from 'bun:test';
import {
  publicBoard,
  readBoard,
} from '@product/game-puzzle-client/result-board';
import {
  gameMessage,
  puzzleMessage,
} from '@product/game-puzzle-client/share-result';
import { sendShare } from '@product/game-puzzle-client/use-share-out';
import { puzzleIdOfLink } from '@product/game-puzzle-shared/puzzle-link';

const position =
  'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
const origin = 'https://example.test';
const privateFields = {
  account: 'user-123',
  opponent: 'Bob',
  space: 'private-456',
  rating: 1523,
  solution: 'd8h4',
  hand: 'hidden',
};
const board = { ...privateFields, position };
const puzzle = {
  ...privateFields,
  id: 'puzzle-1',
  status: 'solved' as const,
  helped: false,
  failed: false,
};

for (const native of [true, false]) {
  for (const [result, summary] of [
    ['won', 'I won'],
    ['lost', 'I lost'],
    ['drawn', 'Draw'],
    ['solved', 'Puzzle solved'],
  ] as const) {
    test(`${result} via ${native ? 'share sheet' : 'clipboard'} contains only the public result`, async () => {
      const message =
        result === 'solved'
          ? puzzleMessage('Chess', puzzle)
          : gameMessage('Chess', result, board.position);
      if (!message) throw new Error('Expected a shareable result');
      const calls: unknown[] = [];
      const copies: string[] = [];
      await sendShare(message, {
        origin: () => origin,
        shareLink: native
          ? async (path, data) => {
              calls.push({ path, data });
            }
          : undefined,
        writeText: async (text) => {
          copies.push(text);
        },
      });
      const title = `Chess · ${summary}`;
      const text =
        title +
        '\n' +
        (result === 'solved'
          ? 'Can you solve it too?'
          : 'See the final board and play a game.');
      const path =
        result === 'solved'
          ? '/chess/puzzle/puzzle-1'
          : '/result/rnb1kbnr-pppp1ppp-8-4p3-6Pq-5P2-PPPPP2P-RNBQKBNR_w_KQkq_-_1_3';
      expect(calls).toEqual(native ? [{ path, data: { title, text } }] : []);
      expect(copies).toEqual(native ? [] : [`${text}\n${origin}${path}`]);
      if (result === 'solved') expect(puzzleIdOfLink(path)).toBe(puzzle.id);
      else
        expect(readBoard(path.slice('/result/'.length))).toEqual({
          gameId: 'chess',
          position,
        });
    });
  }
}

test('only supported public boards can be shared and reopened', () => {
  expect(publicBoard('hand:secret')).toBeNull();
  expect(publicBoard(position + '?tracking=1')).toBeNull();
  expect(readBoard('bad')).toBeNull();
  expect(readBoard('4-01234567')).toBeNull();
  expect(readBoard('4-0101010')).toEqual({
    gameId: 'connect-four',
    position: 'c4:1:0101010',
  });
});

test('a finished Chess960 board keeps its start number through the link', () => {
  for (const [shuffled, token] of [
    [
      '5rk1/8/8/8/8/8/5PPP/3r2K1 w - - 0 30 960:518',
      '5rk1-8-8-8-8-8-5PPP-3r2K1_w_-_-_0_30_960-518',
    ],
    [
      'bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1 960:0',
      'bbqnnrkr-pppppppp-8-8-8-8-PPPPPPPP-BBQNNRKR_w_HFhf_-_0_1_960-0',
    ],
  ] as const) {
    expect(publicBoard(shuffled)).toBe(token);
    expect(readBoard(token)).toEqual({ gameId: 'chess', position: shuffled });
  }
  for (const altered of [
    `${position} 960:1234`,
    `${position} 960:`,
    `${position} 960:518 note`,
    position.replace('KQkq', 'HAha'),
  ])
    expect(publicBoard(altered)).toBeNull();
  expect(readBoard(`${publicBoard(position)}_960:518`)).toBeNull();
});

test('a hint or an earlier failure changes the claim and an unfinished puzzle stays link only', () => {
  expect(puzzleMessage('Chess', { ...puzzle, helped: true })?.text).toContain(
    'with a hint'
  );
  expect(puzzleMessage('Chess', { ...puzzle, failed: true })?.text).toContain(
    'another try'
  );
  expect(puzzleMessage('Chess', { ...puzzle, status: 'solving' })).toBeNull();
});
