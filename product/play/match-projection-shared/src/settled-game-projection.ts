import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { getLoadedChessHistoryCodec } from '@product/match-history-shared/match-history-codec-registry';
import {
  hasMatchHistoryBinaryFlag,
  MATCH_HISTORY_META,
} from '@product/match-history-shared/match-history-meta';
import { decodeUnionSessionGameRow } from '@product/match-history-shared/match-history-sql';

const BOARD_TEXT_DEFAULTS = {
  fen: '',
  pgn: '',
  revision: 0,
  turn: '',
  reason: '',
  draw_offer_by: '',
  rematch_offer_by: '',
} as const;

function boardFields(row: QueryRow): QueryRow {
  return Object.fromEntries(
    Object.entries(BOARD_TEXT_DEFAULTS).map(([key, fallback]) => [
      key,
      row[key] ?? fallback,
    ])
  );
}

function unionSessionRow(
  row: QueryRow,
  matchId: string,
  mhRow: QueryRow
): QueryRow {
  return {
    ...row,
    ...boardFields(row),
    match_id: matchId,
    white_id: mhRow['white_id'] ?? row['white_id'],
    black_id: mhRow['black_id'] ?? row['black_id'],
    mh_m: mhRow['meta'],
    mh_r: mhRow['ratings'] ?? null,
    mh_p: mhRow['payload'] ?? null,
    mh_begun: 1,
  };
}

export function projectSettledGameRow(
  row: QueryRow,
  matchId: string,
  mhRow: QueryRow
): QueryRow | null {
  const meta = mhRow['meta'];
  if (MATCH_HISTORY_META.unpack(meta) === null) return null;
  const needsChess = hasMatchHistoryBinaryFlag(meta);
  const codec = needsChess ? getLoadedChessHistoryCodec() : undefined;
  if (needsChess && codec === undefined) return null;
  return decodeUnionSessionGameRow(unionSessionRow(row, matchId, mhRow), codec);
}
