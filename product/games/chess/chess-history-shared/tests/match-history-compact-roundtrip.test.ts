import { expect, test } from 'bun:test';
import { chessHistoryCodecAdapter } from '@product/chess-history-shared/chess-history-codec-adapter';
import { decodeMatchHistoryPayload } from '@product/match-history-shared/match-history-codec';
import { META_FLAG } from '@product/match-history-shared/match-history-meta';
import {
  decodeFriendSessionRow,
  formatOnlineWireRow,
} from '@product/match-history-shared/match-history-wire';
import {
  buildFriendMatchHistoryRow,
  buildOnlineMatchHistoryRow,
} from '@product/match-history-shared/match-history-writer';
import { Chess } from 'chess.js';

const FORTY_MOVE_PGN =
  '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 13. Nf1 Bf8 14. Ng3 g6 15. a4 c5 16. d5 c4 17. Bg5 h6 18. Be3 Nc5 19. Qd2 h5 20. Bg5 Be7 21. Ra3 Nfd7 22. Bxe7 Rxe7 23. Rea1 Qb6 24. Ne2 a5 25. axb5 Qxb5 26. Nc1 Rb8 27. R3a2 Ba8 28. Qe3 Nb6 29. Nb3 Nxb3 30. Bxb3 Qxb3 31. Rxa5 Qxb2 32. R1a2 Qb1+ 33. Kh2 Reb7 34. Qh6 Qd3 35. Ng5 Qxc3 36. Qh7+ Kf8 37. Qh8+ Ke7 38. Qg7 Ke8 39. Ra8 Nxa8 40. Rxa8';

const NOW_ISO = '2026-12-31T20:00:00.000Z';

function buildOnlineFortyMoveRow(board: Chess) {
  const clocks = board
    .history()
    .map((_, index) => Math.max(10_000, 300_000 - index * 2_500));
  return buildOnlineMatchHistoryRow(
    {
      id: 'online-40',
      whiteId: 'alice',
      blackId: 'bob',
      fen: board.fen(),
      pgn: FORTY_MOVE_PGN,
      outcome: 'white',
      reason: 'resign',
      timeControl: '5+0',
      stakes: 'rated',
      whiteRating: '1520?',
      blackRating: '1495',
      whiteRatingDiff: 12,
      blackRatingDiff: -12,
      remainingClocksMs: clocks,
      endedAtIso: NOW_ISO,
    },
    chessHistoryCodecAdapter
  );
}

test('online chess match encodes to compact W/AD binary and decodes full replay wire row', () => {
  const board = new Chess();
  board.loadPgn(FORTY_MOVE_PGN);
  const row = buildOnlineFortyMoveRow(board);
  expect(row.extraSeats).toEqual([]);
  expect(row.payload.length).toBeLessThan(260);
  const decoded = decodeMatchHistoryPayload(
    { meta: row.meta, payload: row.payload },
    chessHistoryCodecAdapter
  );
  expect(decoded.kind).toBe('chess');
  if (decoded.kind !== 'chess') return;
  expect(decoded.version).toBe(1);
  expect(decoded.clockResolutionPolicy).toBe('replay-only');
  expect(decoded.moves).toHaveLength(board.history().length);
  expect(decoded.finalFen).toBe(board.fen());
  const wire = formatOnlineWireRow(
    {
      id: row.id,
      created_at: row.endedAt,
      updated_at: row.endedAt,
      deleted_at: null,
      white_id: row.whiteId,
      black_id: row.blackId,
      red_id: null,
      blue_id: null,
      rematch_of: null,
      meta: row.meta,
      ratings: row.ratings,
      payload: row.payload,
    },
    chessHistoryCodecAdapter
  );
  expect(wire).toMatchObject({
    match_id: 'online-40',
    fen: board.fen(),
    white_rating: '1520?',
    white_rating_diff: 12,
    black_rating: '1495',
    black_rating_diff: -12,
    revision: board.history().length,
  });
  expect(String(wire['pgn'])).toContain('40. Rxa8 1-0');
  expect(wire).not.toHaveProperty('mh_m');
  expect(wire).not.toHaveProperty('erased_seats');
});

test('Chess960 online match falls back cleanly to generic v1 JSON without losing replay', () => {
  const start960 =
    'bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1 960:0';
  const row = buildOnlineMatchHistoryRow(
    {
      id: 'online-960',
      whiteId: 'alice',
      blackId: 'bob',
      fen: start960,
      pgn: '',
      outcome: 'aborted',
      reason: 'abort',
      timeControl: '5+0',
      stakes: 'casual',
      endedAtIso: NOW_ISO,
    },
    chessHistoryCodecAdapter
  );
  const decoded = decodeMatchHistoryPayload(
    { meta: row.meta, payload: row.payload },
    chessHistoryCodecAdapter
  );
  expect(decoded).toMatchObject({
    kind: 'generic',
    version: 1,
    gameId: 'chess960',
    finalFen: start960,
  });
});

function buildErasedFriendWire(
  write: NonNullable<ReturnType<typeof buildFriendMatchHistoryRow>>
) {
  return decodeFriendSessionRow(
    {
      id: write.id,
      space_id: write.spaceId,
      game_id: 'chess',
      white_id: null,
      black_id: 'bob',
      red_id: null,
      blue_id: null,
      outcome: 'white',
      winners: null,
      started_at: NOW_ISO,
      ended_at: NOW_ISO,
      record: write.payload,
      created_at: NOW_ISO,
      updated_at: NOW_ISO,
      deleted_at: null,
      mh_m: Number(BigInt(write.meta) | (BigInt(META_FLAG.erasedWhite) << 27n)),
    },
    chessHistoryCodecAdapter
  );
}

test('friend-space chess match encodes to W/AD binary and reconstructs GameSession JSON with erased seat', () => {
  const moves = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
  const board = new Chess();
  const sanMoves = moves.map((uci) => {
    const move = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    return move.san;
  });
  const write = buildFriendMatchHistoryRow(
    {
      id: 'space-1:sess-1',
      spaceId: 'space-1',
      gameId: 'chess',
      whiteId: 'alice',
      blackId: 'bob',
      redId: null,
      blueId: null,
      outcome: 'white',
      winners: null,
      reason: 'checkmate',
      timeControl: '5+0',
      finalFen: board.fen(),
      moves,
      remainingClocksMs: [
        299_000, 298_000, 297_000, 296_000, 295_000, 294_000, 293_000,
      ],
      hadStandIn: false,
      rewound: false,
      endedAtIso: NOW_ISO,
      extras: { san: sanMoves, sk: ['p', 'p', 'c', 'c'] },
    },
    chessHistoryCodecAdapter
  );
  expect(write).not.toBeNull();
  if (write === null) return;
  expect(write.payload).not.toContain('alice');
  expect(write.payload).not.toContain('bob');
  expect(write.payload.length).toBeLessThan(40);
  const erasedWire = buildErasedFriendWire(write);
  expect(erasedWire).not.toBeNull();
  expect(erasedWire?.['white_id']).toBe('deleted:space-1:sess-1:white');
  expect(erasedWire?.['black_id']).toBe('bob');
  const raw: unknown = JSON.parse(String(erasedWire?.['record']));
  expect(raw).toMatchObject({
    id: 'sess-1',
    white: { kind: 'person', person: 'deleted' },
    black: { kind: 'person', person: 'bob' },
    fen: board.fen(),
  });
  const parsedMoves =
    typeof raw === 'object' &&
    raw !== null &&
    'moves' in raw &&
    Array.isArray(raw.moves)
      ? raw.moves
      : [];
  expect(parsedMoves.at(-1)).toEqual({ uci: 'h5f7', san: 'Qxf7#' });
});

function buildLegacyFriendFixture(board: Chess) {
  const moves = board.history({ verbose: true });
  return JSON.stringify({
    id: 'm40',
    creator: 'alice',
    mode: 'vs-human',
    status: 'completed',
    white: { kind: 'person', person: 'alice' },
    black: { kind: 'person', person: 'bob' },
    red: { kind: 'closed', person: '' },
    blue: { kind: 'closed', person: '' },
    sides: ['white', 'black'],
    ready: [],
    minutes: 5,
    increment: 0,
    difficulty: {
      white: 'medium',
      black: 'medium',
      red: 'medium',
      blue: 'medium',
    },
    revision: moves.length,
    startedAt: Date.parse(NOW_ISO) - 60_000,
    endedAt: Date.parse(NOW_ISO),
    turnStartedAt: null,
    remaining: { white: 140_000, black: 142_000, red: 0, blue: 0 },
    turn: 'white',
    fen: board.fen(),
    moves: moves.map((m) => ({
      uci: `${m.from}${m.to}${m.promotion ?? ''}`,
      san: m.san,
    })),
    outcome: 'white wins',
    outcomeReason: 'resign',
    drawAcceptedBy: [],
    drawOfferedBy: '',
    declinedOffers: [],
    awaiting: [],
    committed: [],
    standIns: [],
    hadStandIn: false,
  });
}

function buildCompactFortyFixtures(board: Chess) {
  const fullPgn = board.pgn();
  const moves = board.history({ verbose: true });
  const clocks = moves.map((_, i) => 300_000 - i * 2_000);
  const online = buildOnlineMatchHistoryRow(
    {
      id: 'm40',
      whiteId: 'alice',
      blackId: 'bob',
      fen: board.fen(),
      pgn: fullPgn,
      outcome: 'white',
      reason: 'resign',
      timeControl: '5+0',
      stakes: 'rated',
      whiteRating: '1520?',
      blackRating: '1495',
      whiteRatingDiff: 12,
      blackRatingDiff: -12,
      remainingClocksMs: clocks,
      endedAtIso: NOW_ISO,
    },
    chessHistoryCodecAdapter
  );
  const friend = buildFriendMatchHistoryRow(
    {
      id: 'space:m40',
      spaceId: 'space',
      gameId: 'chess',
      whiteId: 'alice',
      blackId: 'bob',
      redId: null,
      blueId: null,
      outcome: 'white',
      winners: null,
      reason: 'resign',
      timeControl: '5+0',
      finalFen: board.fen(),
      moves: moves.map((m) => `${m.from}${m.to}${m.promotion ?? ''}`),
      remainingClocksMs: clocks,
      hadStandIn: false,
      rewound: false,
      endedAtIso: NOW_ISO,
      extras: { san: moves.map((m) => m.san), sk: ['p', 'p', 'c', 'c'] },
    },
    chessHistoryCodecAdapter
  );
  return { online, friend };
}

test('measures exact 40-move chess byte reduction per match (legacy vs compact)', () => {
  const board = new Chess();
  board.loadPgn(FORTY_MOVE_PGN);
  const fullPgn = board.pgn();
  const moves = board.history({ verbose: true });
  const turnTimes = moves
    .map(
      (_, i) =>
        `${String(i + 1)},${i % 2 === 0 ? 'white' : 'black'},2000,${String(300_000 - i * 2_000)};`
    )
    .join('');
  const { online, friend } = buildCompactFortyFixtures(board);
  const legacyFriend = buildLegacyFriendFixture(board);
  expect(friend).not.toBeNull();
  const legacyOnlinePayloadBytes =
    fullPgn.length + turnTimes.length + board.fen().length;
  expect(online.payload.length).toBeLessThan(legacyOnlinePayloadBytes / 5);
  expect(friend?.payload.length ?? 9999).toBeLessThan(legacyFriend.length / 8);
});
