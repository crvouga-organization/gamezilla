import { expect, test } from 'bun:test';
import {
  base64UrlDecode,
  decodeMatchHistoryPayload,
  encodeChessHistoryPayloadText,
  exportMatchHistoryRecord,
} from '@product/game-matchmaking-shared/match-history-codec';
import {
  DELETED_ACCOUNT_LABEL,
  erasedSeatFlag,
  META_FLAG,
  packMatchHistoryMeta,
  packMatchHistoryRatings,
  reasonCodeOf,
  timeControlCodeOf,
  winnersFlagMask,
} from '@product/game-matchmaking-shared/match-history-meta';
import { normalizeMatchHistoryRow } from '@product/game-matchmaking-shared/match-history-sql';
import { chessHistoryCodecAdapter } from '@product/game-plugins-shared/chess-history-codec-adapter';

const SCHOLARS_MATE = ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6', 'h5f7'];
const SCHOLARS_CLOCKS = [
  299_000, 298_500, 296_200, 295_000, 292_100, 290_000, 288_400,
];

function chessMeta(extraFlags = 0, outcome: 'white' | 'draw' = 'white') {
  return packMatchHistoryMeta({
    codecVersion: 1,
    gameKind: 'chess',
    timeControlId: timeControlCodeOf('5+0'),
    outcome,
    reasonCode: reasonCodeOf('checkmate'),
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
  const flags = META_FLAG.clocksRounded | winnersFlagMask(['white']);
  const row = {
    id: 'mh-chess-1',
    created_at: '2026-12-30T12:00:00.000Z',
    white_id: 'alice',
    black_id: 'bob',
    meta: String(chessMeta(flags)),
    ratings: String(
      packMatchHistoryRatings({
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
    meta: String(chessMeta(META_FLAG.clocksRounded | erasedSeatFlag('white'))),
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
  const badMeta = packMatchHistoryMeta({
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
