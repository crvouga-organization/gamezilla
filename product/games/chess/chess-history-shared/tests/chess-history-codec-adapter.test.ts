import { expect, test } from 'bun:test';
import { chessHistoryCodecAdapter } from '@product/chess-history-shared/chess-history-codec-adapter';
import { chessRules } from '@product/chess-match-shared/chess-rules';
import {
  decodeArchivedPgnFromRow,
  hydrateArchivedGameRowsAsync,
} from '@product/match-history-shared/match-history-archive';
import {
  base64UrlDecode,
  decodeMatchHistoryPayload,
  encodeChessHistoryPayloadText,
} from '@product/match-history-shared/match-history-codec';
import {
  registerChessHistoryCodecLoader,
  resetRegisteredChessHistoryCodecForTests,
} from '@product/match-history-shared/match-history-codec-registry';
import { exportMatchHistoryRecord } from '@product/match-history-shared/match-history-export';
import {
  DELETED_ACCOUNT_LABEL,
  MATCH_HISTORY_META,
  MATCH_HISTORY_RATINGS,
  META_CODES,
  META_FLAG,
  META_FLAGS,
} from '@product/match-history-shared/match-history-meta';
import { normalizeMatchHistoryRow } from '@product/match-history-shared/match-history-sql';

const SCHOLARS_MATE = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
const SCHOLARS_CLOCKS = [
  299_000, 298_500, 296_200, 295_000, 292_100, 290_000, 288_400,
];

function chessMeta(extraFlags = 0, outcome: 'white' | 'draw' = 'white') {
  return MATCH_HISTORY_META.pack({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: META_CODES.timeControl('5+0'),
    outcome,
    reasonCode: META_CODES.reason('checkmate'),
    flags: META_FLAG.chessBinary | META_FLAG.rated | extraFlags,
  });
}

test('encodes and decodes Scholar mate with rounded clocks and version', () => {
  const encoded = encodeChessHistoryPayloadText(chessHistoryCodecAdapter, {
    moves: SCHOLARS_MATE,
    remainingClocksMs: SCHOLARS_CLOCKS,
  });
  expect(encoded.ok).toBe(true);
  if (!encoded.ok) return;
  expect(encoded.value).toBe('AQIHJ2OEEBHQjnW6YJE');
  const flags = META_FLAG.clocksRounded | META_FLAGS.winnersMask(['white']);
  const row = {
    id: 'mh-chess-1',
    created_at: '2026-12-30T12:00:00.000Z',
    white_id: 'alice',
    black_id: 'bob',
    meta: String(chessMeta(flags)),
    ratings: String(
      MATCH_HISTORY_RATINGS.pack({
        whiteBefore: 1500,
        whiteDiff: 12,
        blackBefore: 1500,
        blackDiff: -12,
      })
    ),
    payload: encoded.value,
  };
  const decoded = decodeMatchHistoryPayload(row, chessHistoryCodecAdapter);
  expect(decoded.kind).toBe('chess');
  if (decoded.kind !== 'chess') return;
  expect(decoded.version).toBe(1);
  expect(decoded.clockResolutionPolicy).toBe('replay-only');
  expect(decoded.moves.map((m) => m.uci)).toEqual(SCHOLARS_MATE);
  expect(decoded.moves.at(-1)?.san).toBe('Qxf7#');
  expect(decoded.remainingClocksMs).toHaveLength(SCHOLARS_CLOCKS.length);
  const normalized = normalizeMatchHistoryRow(row, chessHistoryCodecAdapter);
  expect(normalized['pgn']).toContain('4. Qxf7# 1-0');
  expect(normalized['white_rating']).toBe('1500');
  expect(normalized['black_rating_diff']).toBe(-12);
});

test('supports en passant, underpromotion, and custom FEN round-trips', () => {
  const customFen = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
  const encoded = encodeChessHistoryPayloadText(chessHistoryCodecAdapter, {
    startFen: customFen,
    moves: ['a7a8n'],
  });
  expect(encoded.ok).toBe(true);
  if (!encoded.ok) return;
  const decoded = decodeMatchHistoryPayload(
    { meta: chessMeta(), payload: encoded.value },
    chessHistoryCodecAdapter
  );
  expect(decoded.kind).toBe('chess');
  if (decoded.kind !== 'chess') return;
  expect(decoded.startFen).toBe(customFen);
  expect(decoded.moves[0]?.uci).toBe('a7a8n');
});

test('privacy export decodes erased chess match cleanly for opponent', () => {
  const encoded = encodeChessHistoryPayloadText(chessHistoryCodecAdapter, {
    moves: SCHOLARS_MATE,
    remainingClocksMs: SCHOLARS_CLOCKS,
  });
  expect(encoded.ok).toBe(true);
  if (!encoded.ok) return;
  const row = {
    id: 'mh-erased',
    created_at: '2026-12-30T12:00:00.000Z',
    white_id: null,
    black_id: 'bob',
    meta: String(
      chessMeta(META_FLAG.clocksRounded | META_FLAGS.erasedFlag('white'))
    ),
    ratings: null,
    payload: encoded.value,
  };
  const exported = exportMatchHistoryRecord(row, chessHistoryCodecAdapter);
  expect(exported).not.toBeNull();
  expect(exported?.white).toBe(DELETED_ACCOUNT_LABEL);
  expect(exported?.black).toBe('bob');
  expect(exported?.pgn).toContain(`[White "${DELETED_ACCOUNT_LABEL}"]`);
  expect(exported?.pgn).toContain('[Black "bob"]');
  expect(exported?.pgn).toContain('Qxf7#');
  expect(exported?.moves).toEqual(SCHOLARS_MATE);
});

test('rejects unknown codec version, missing decoder, and corrupt bytes', () => {
  const encoded = encodeChessHistoryPayloadText(chessHistoryCodecAdapter, {
    moves: SCHOLARS_MATE,
  });
  expect(encoded.ok).toBe(true);
  if (!encoded.ok) return;
  expect(
    decodeMatchHistoryPayload({ meta: chessMeta(), payload: encoded.value })
  ).toMatchObject({ kind: 'error', code: 'missing-chess-codec' });
  const badMeta = MATCH_HISTORY_META.pack({
    codecVersion: 2,
    gameKind: 'chess',
    timeControlId: 0,
    outcome: 'white',
    reasonCode: 0,
    flags: META_FLAG.chessBinary,
  });
  expect(
    decodeMatchHistoryPayload(
      { meta: badMeta, payload: encoded.value },
      chessHistoryCodecAdapter
    )
  ).toMatchObject({ kind: 'error', code: 'unsupported-meta-version' });
  const raw = base64UrlDecode(encoded.value);
  expect(raw).not.toBeNull();
  if (raw === null) return;
  const flipped = new Uint8Array(raw);
  flipped[0] = 99;
  expect(chessHistoryCodecAdapter.decode(flipped)).toMatchObject({
    ok: false,
    error: { code: 'unsupported-version' },
  });
});

test('refuses a Chess960 start instead of storing it without its castling rights', () => {
  for (const startFen of [
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1 960:518',
    'bbqnnrkr/pppppppp/8/8/8/8/PPPPPPPP/BBQNNRKR w HFhf - 0 1 960:0',
    'rkrnnqbb/pppppppp/8/8/8/8/PPPPPPPP/RKRNNQBB w CAca - 0 1 960:959',
  ]) {
    const encoded = encodeChessHistoryPayloadText(chessHistoryCodecAdapter, {
      startFen,
      moves: [],
    });
    expect(encoded).toMatchObject({
      ok: false,
      error: { code: 'unsupported-variant' },
    });
  }
});

test('a decoder failure affects only its game and leaves the v1 replay intact after rollback', () => {
  const row = {
    id: 'scholars',
    meta: chessMeta(),
    payload: 'AQIHJ2OEEBHQjnW6YJE',
  };
  const unavailable = {
    ...chessHistoryCodecAdapter,
    decode: () => {
      throw new Error('internal decoder detail');
    },
  };
  for (const codec of [
    unavailable,
    chessHistoryCodecAdapter,
    unavailable,
    chessHistoryCodecAdapter,
  ]) {
    const exported = exportMatchHistoryRecord(row, codec);
    expect(exported?.outcome).toBe('white');
    if (codec === unavailable) {
      expect(exported?.moves).toEqual([]);
      expect(exported?.decodeError).toBe(
        'decoder-failed: chess history replay unavailable'
      );
    } else {
      expect(exported?.moves).toEqual(SCHOLARS_MATE);
      expect(exported?.pgn).toContain('4. Qxf7# 1-0');
    }
  }
});

const archivedMeta = 70369285769745n;

test('archived Scholar’s Mate PGN hydrates cleanly and replays all 7 moves via chessRules.moves', async () => {
  const archivedPayload = 'AQYHJ2OEECI5iOdsXQ';
  const finalFen =
    'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4';
  const directPgn = decodeArchivedPgnFromRow(
    {
      meta: archivedMeta,
      payload: archivedPayload,
      white_id: 'alice',
      black_id: 'bob',
    },
    chessHistoryCodecAdapter
  );
  expect(directPgn).toBe(
    '[White "alice"]\n[Black "bob"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'
  );
  const replayedMoves = chessRules.moves(finalFen, directPgn, []);
  expect(replayedMoves.map((move) => move.label)).toEqual([
    'e4',
    'e5',
    'Qh5',
    'Nc6',
    'Bc4',
    'Nf6',
    'Qxf7#',
  ]);
  expect(replayedMoves.at(-1)?.after).toBe(finalFen);
  for (let i = 1; i < replayedMoves.length; i += 1) {
    expect(replayedMoves[i]?.before).toBe(replayedMoves[i - 1]?.after);
  }
  registerChessHistoryCodecLoader(() =>
    Promise.resolve(chessHistoryCodecAdapter)
  );
  try {
    const [hydrated] = await hydrateArchivedGameRowsAsync([
      {
        id: 'scholars',
        outcome: 'white',
        fen: finalFen,
        pgn: '',
        mh_m: archivedMeta,
        mh_p: archivedPayload,
        mh_w: 'alice',
        mh_b: 'bob',
      },
    ]);
    expect(hydrated?.['pgn']).toBe(directPgn);
    for (const key of ['mh_m', 'mh_p', 'mh_w', 'mh_b']) {
      expect(key in (hydrated ?? {})).toBe(false);
    }
  } finally {
    resetRegisteredChessHistoryCodecForTests();
  }
});

test('an encoded empty game decodes to an empty PGN', () => {
  const emptyEncoded = chessHistoryCodecAdapter.encode({ moves: [] });
  expect(emptyEncoded.ok).toBe(true);
  if (emptyEncoded.ok) {
    expect(
      decodeArchivedPgnFromRow(
        {
          meta: archivedMeta,
          payload: Buffer.from(emptyEncoded.value).toString('base64url'),
          white_id: 'alice',
          black_id: 'bob',
        },
        chessHistoryCodecAdapter
      )
    ).toBe('');
  }
});
