import type sql from '@platform/sql-shared/sql';
import {
  type ChessHistoryCodecPort,
  decodeMatchHistoryPayload,
} from './match-history-codec';
import { formatMatchHistoryPgn } from './match-history-export';
import {
  MATCH_HISTORY_META,
  META_FLAG,
  META_FLAGS,
} from './match-history-meta';

type CodecLoader = () => Promise<ChessHistoryCodecPort>;

type CodecRegistryState = {
  loader?: CodecLoader | undefined;
  loaded?: ChessHistoryCodecPort | undefined;
  loading?: Promise<ChessHistoryCodecPort | undefined> | undefined;
};

const CODEC_REGISTRY: CodecRegistryState = {};

export function registerChessHistoryCodecLoader(loader: CodecLoader): void {
  CODEC_REGISTRY.loader = loader;
}

export function getLoadedChessHistoryCodec():
  | ChessHistoryCodecPort
  | undefined {
  return CODEC_REGISTRY.loaded;
}

export function loadRegisteredChessHistoryCodec(): Promise<
  ChessHistoryCodecPort | undefined
> {
  if (CODEC_REGISTRY.loaded !== undefined) {
    return Promise.resolve(CODEC_REGISTRY.loaded);
  }
  if (CODEC_REGISTRY.loader === undefined) return Promise.resolve(undefined);
  if (CODEC_REGISTRY.loading !== undefined) return CODEC_REGISTRY.loading;
  CODEC_REGISTRY.loading = CODEC_REGISTRY.loader().then(
    (codec) => {
      CODEC_REGISTRY.loaded = codec;
      CODEC_REGISTRY.loading = undefined;
      return codec;
    },
    () => {
      CODEC_REGISTRY.loading = undefined;
      return undefined;
    }
  );
  return CODEC_REGISTRY.loading;
}

export function resetRegisteredChessHistoryCodecForTests(): void {
  CODEC_REGISTRY.loader = undefined;
  CODEC_REGISTRY.loaded = undefined;
  CODEC_REGISTRY.loading = undefined;
}

export function hasMatchHistoryBinaryFlag(rawMeta: unknown): boolean {
  const meta = MATCH_HISTORY_META.unpack(rawMeta);
  return meta !== null && (meta.flags & META_FLAG.chessBinary) !== 0;
}

export type MinimalSqlWriter = {
  run: (query: ReturnType<typeof sql>) => Promise<{ readonly changes: number }>;
  query: <T extends Record<string, unknown>>(
    query: ReturnType<typeof sql<T>>
  ) => Promise<T[]>;
};

export function archivedPgnSql(sqlTag: typeof sql, gameId: string) {
  return sqlTag<{
    readonly meta: unknown;
    readonly payload: unknown;
    readonly white_id: unknown;
    readonly black_id: unknown;
  }>`SELECT meta, payload, white_id, black_id FROM match_history WHERE id = ${gameId}`;
}

export async function readArchivedPgnWith(
  sqlTag: typeof sql,
  tx: MinimalSqlWriter,
  gameId: string
): Promise<string> {
  const rows = await tx.query(archivedPgnSql(sqlTag, gameId));
  const row = rows[0];
  if (row === undefined) return '';
  const meta = MATCH_HISTORY_META.unpack(row.meta);
  if (meta === null) return '';
  const codec = hasMatchHistoryBinaryFlag(row.meta)
    ? await loadRegisteredChessHistoryCodec()
    : undefined;
  const decoded = decodeMatchHistoryPayload(row, codec);
  if (decoded.kind === 'chess') {
    const erased = META_FLAGS.erasedSeats(meta.flags);
    return formatMatchHistoryPgn({
      meta,
      whiteLabel: MATCH_HISTORY_META.seatLabel(
        typeof row.white_id === 'string' ? row.white_id : null,
        erased.includes('white')
      ),
      blackLabel: MATCH_HISTORY_META.seatLabel(
        typeof row.black_id === 'string' ? row.black_id : null,
        erased.includes('black')
      ),
      sanMoves: decoded.moves.map((move) => move.san),
      startFen: decoded.startFen,
    });
  }
  return decoded.kind === 'generic'
    ? (decoded.extras?.pg ?? decoded.moves[0] ?? '')
    : '';
}
