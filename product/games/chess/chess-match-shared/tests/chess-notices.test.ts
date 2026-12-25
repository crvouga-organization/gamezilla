import { expect, test } from 'bun:test';
import { chessNoticeText as notice } from '@libs/chess-rules-shared-ts/chess-notice-text';
import {
  chessGameRecord,
  chessRules,
} from '@libs/chess-rules-shared-ts/chess-rules';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { GameRecordMetadata } from '@pkgs/turn-game-shared-ts/game-rules';
import { Chess } from 'chess.js';

const participants = [
  { name: 'Ada "Ace" Smith', rating: '1712?' },
  { name: 'Ben\\Lee', rating: 'unrated' },
];
const metadata: GameRecordMetadata = {
  participants,
  outcome: 'black',
  reason: 'checkmate',
  timeControl: { minutes: 3, incrementSeconds: 2, daysPerMove: 0 },
};

test('a clocked checkmate carries the correct board, winner, player tags and ending into the PGN', () => {
  const actions = ['f2f3', 'e7e5', 'g2g4'];
  const before = chessRules.replay(actions, 3);
  const finish = present(chessRules.play(before, 'd8h4', '', actions), 'mate');
  expect(finish.winner).toBe('black');
  expect(notice.ending(present(finish.reason, 'ending'))).toBe('By checkmate.');
  const record = chessGameRecord(finish.position, finish.history, metadata);
  const copy = new Chess();
  copy.loadPgn(record);
  expect(copy.fen()).toBe(finish.position);
  expect(copy.isCheckmate()).toBe(true);
  expect(copy.getHeaders()['BlackElo']).toBeUndefined();
  expect(copy.getHeaders()).toMatchObject({
    White: "Ada 'Ace' Smith",
    Black: 'Ben/Lee',
    WhiteElo: '1712',
    Result: '0-1',
    TimeControl: '180+2',
    Termination: 'normal',
  });
});

test('correspondence forfeits use per-move seconds and timeout draws name the side that flagged', () => {
  const first = present(
    chessRules.play(chessRules.initial(), 'e2e4', '', []),
    'e4'
  );
  const record = chessGameRecord(first.position, first.history, {
    ...metadata,
    reason: 'timeout',
    timeControl: { minutes: 0, incrementSeconds: 0, daysPerMove: 3 },
    outcome: 'white',
  });
  expect(record).toContain('[TimeControl "1/259200"]');
  expect(record).toContain('[Termination "time forfeit"]');
  expect(record).toEndWith('1. e4 1-0');
  for (const [side, name] of [
    ['white', 'White'],
    ['black', 'Black'],
  ] as const) {
    expect(notice.side(side)).toBe(name);
    expect(notice.timeoutDraw(side)).toBe(
      name + ' ran out of time, but the other side cannot checkmate.'
    );
  }
  expect(notice.ending('insufficient material')).toBe(
    'Neither side can checkmate.'
  );
  expect(notice.ending('time forfeit')).toBeUndefined();
});

test('PGN export refuses a missing opponent, a third player or a non-chess result', () => {
  const start = chessRules.initial();
  for (const roster of [
    participants.slice(1),
    [...participants, ...participants.slice(1)],
  ])
    expect(() =>
      chessGameRecord(start, '', { ...metadata, participants: roster })
    ).toThrow('exactly two participants');
  for (const outcome of ['blue', ['white', 'black']] as const)
    expect(() => chessGameRecord(start, '', { ...metadata, outcome })).toThrow(
      'a chess side or a draw'
    );
});
