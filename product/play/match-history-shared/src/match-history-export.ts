import { present } from '@platform/assert-shared/present';
import {
  type DecodedMatchHistoryPayload,
  decodeMatchHistoryPayload,
  type MatchHistoryRowLike,
  type PortableMatchHistoryExport,
  STANDARD_START_FEN,
} from './match-history-codec';
import {
  DELETED_ACCOUNT_LABEL,
  MATCH_HISTORY_META,
  MATCH_HISTORY_META_VERSION,
  MATCH_HISTORY_RATINGS,
  type MatchHistoryMeta,
  META_CODES,
  META_FLAG,
  META_FLAGS,
} from './match-history-meta';

function pgnResultToken(meta: MatchHistoryMeta): string {
  if (meta.outcome === 'white') return '1-0';
  if (meta.outcome === 'black') return '0-1';
  if (meta.outcome === 'draw') return '1/2-1/2';
  return '*';
}

function formatMoveText(sanMoves: readonly string[]): string {
  const tokens: string[] = [];
  for (let i = 0; i < sanMoves.length; i += 2) {
    const white = present(sanMoves[i], 'white SAN move');
    const black = sanMoves[i + 1];
    const moveNo = String(Math.floor(i / 2) + 1);
    tokens.push(black ? `${moveNo}. ${white} ${black}` : `${moveNo}. ${white}`);
  }
  return tokens.join(' ');
}

export function formatMatchHistoryPgn(args: {
  readonly meta: MatchHistoryMeta;
  readonly whiteLabel: string;
  readonly blackLabel: string;
  readonly sanMoves: readonly string[];
  readonly startFen?: string;
}): string {
  const result = pgnResultToken(args.meta);
  const body = formatMoveText(args.sanMoves);
  const moves = body.length > 0 ? `${body} ${result}` : result;
  const setup =
    args.startFen !== undefined && args.startFen !== STANDARD_START_FEN
      ? ['[SetUp "1"]', `[FEN "${args.startFen}"]`]
      : [];
  return [
    `[White "${args.whiteLabel || DELETED_ACCOUNT_LABEL}"]`,
    `[Black "${args.blackLabel || DELETED_ACCOUNT_LABEL}"]`,
    `[Result "${result}"]`,
    ...setup,
    '',
    moves,
  ].join('\n');
}

function isoOrNull(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function buildExportBase(
  row: MatchHistoryRowLike,
  meta: MatchHistoryMeta
): PortableMatchHistoryExport {
  const erasedSeats = META_FLAGS.erasedSeats(meta.flags);
  const white = MATCH_HISTORY_META.seatLabel(
    typeof row.white_id === 'string' ? row.white_id : null,
    erasedSeats.includes('white')
  );
  const black = MATCH_HISTORY_META.seatLabel(
    typeof row.black_id === 'string' ? row.black_id : null,
    erasedSeats.includes('black')
  );
  return {
    id: String(row.id ?? ''),
    endedAt: isoOrNull(row.created_at),
    source: 'match_history',
    codecVersion: meta.codecVersion,
    gameKind: meta.gameKind,
    timeControl: META_CODES.timeControlLabel(meta.timeControlId),
    outcome: meta.outcome,
    winners: META_FLAGS.winners(meta.flags),
    reason: META_CODES.reasonLabel(meta.reasonCode),
    rated:
      meta.codecVersion === MATCH_HISTORY_META_VERSION &&
      (meta.flags & META_FLAG.rated) !== 0,
    clocksRounded: (meta.flags & META_FLAG.clocksRounded) !== 0,
    erasedSeats,
    white,
    black,
    ratings:
      meta.codecVersion === MATCH_HISTORY_META_VERSION
        ? MATCH_HISTORY_RATINGS.unpack(row.ratings)
        : null,
    moves: [],
  };
}

function attachDecodedExport(
  base: PortableMatchHistoryExport,
  meta: MatchHistoryMeta,
  decoded: DecodedMatchHistoryPayload
): PortableMatchHistoryExport {
  if (decoded.kind === 'error') {
    return { ...base, decodeError: `${decoded.code}: ${decoded.message}` };
  }
  if (decoded.kind === 'chess') {
    const sanMoves = decoded.moves.map((move) => move.san);
    return {
      ...base,
      moves: decoded.moves.map((move) => move.uci),
      sanMoves,
      startFen: decoded.startFen,
      finalFen: decoded.finalFen,
      remainingClocksMs: decoded.remainingClocksMs,
      pgn: formatMatchHistoryPgn({
        meta,
        whiteLabel: base.white,
        blackLabel: base.black,
        sanMoves,
        startFen: decoded.startFen,
      }),
    };
  }
  return {
    ...base,
    moves: decoded.moves,
    ...(decoded.startFen !== undefined ? { startFen: decoded.startFen } : {}),
    ...(decoded.finalFen !== undefined ? { finalFen: decoded.finalFen } : {}),
    ...(decoded.remainingClocksMs !== undefined
      ? { remainingClocksMs: decoded.remainingClocksMs }
      : {}),
  };
}

export function exportMatchHistoryRecord(
  row: MatchHistoryRowLike,
  chessCodec?: Parameters<typeof decodeMatchHistoryPayload>[1]
): PortableMatchHistoryExport | null {
  const meta = MATCH_HISTORY_META.unpack(row.meta);
  if (meta === null) return null;
  return attachDecodedExport(
    buildExportBase(row, meta),
    meta,
    decodeMatchHistoryPayload(row, chessCodec)
  );
}
